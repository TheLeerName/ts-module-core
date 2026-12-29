import Core from "./index.js";
import { BaseData } from "./data.js";

import fs from "fs";

export interface ModuleDependency {
	readonly name: string;
	readonly optional?: boolean;
}

export interface ModuleInitializationFailure {
	readonly name: string;
	readonly status: "disabled" | "load_failed" | "dependency_failed" | "initialization_failed";
	readonly causedBy?: unknown;
}

export interface IModule {
	readonly name: string;
	readonly dependencies?: readonly ModuleDependency[];
	readonly data?: BaseData;
	readonly log?: ReturnType<typeof Core.log.makeFunctions>;

	load?(): Promise<void> | void;
	initialize?(): Promise<void> | void;
}

type BeforeInitializeCallback = (module: IModule) => void | Promise<void>;
type AfterInitializeCallback = (module: IModule | string) => void | Promise<void>;
type InitializeEvent = "before" | "after";

interface InitializeCallback {
	readonly owner: IModule;
	readonly callback: BeforeInitializeCallback | AfterInitializeCallback;
}

type ModuleStatus = "loaded" | "preparing" | "prepared" | "initializing" | "initialized" | "failed" | "skipped";

interface ModuleRecord {
	readonly module: IModule;
	readonly folder: string;
	status: ModuleStatus;
	error?: unknown;
}

/** key is module name */
export class Modules {
	/** Modules that are available in the current process. */
	readonly instances: Set<IModule> = new Set();
	readonly folders: Map<string, string> = new Map();

	protected readonly records: Map<string, ModuleRecord> = new Map();
	protected readonly failedFolders: Map<string, unknown> = new Map();
	protected readonly disabledFolders: Set<string> = new Set();
	protected readonly beforeCallbacks: Map<string, InitializeCallback[]> = new Map();
	protected readonly afterCallbacks: Map<string, InitializeCallback[]> = new Map();
	protected readonly registeredDependencies: Map<string, Map<string, boolean>> = new Map();
	protected readonly processedBefore: Set<string> = new Set();
	protected readonly processedAfter: Set<string> = new Set();
	protected orderedRecords: ModuleRecord[] = [];
	protected loaded = false;
	protected prepared = false;
	protected initialized = false;

	is<Module extends IModule>(module: IModule, name: string): module is Module {
		return module.name === name;
	}

	onInitialize<Module extends IModule>(_this: IModule, name: string, event: "before", callback: (module: Module) => void | Promise<void>, options?: {optional?: boolean}): this;
	onInitialize<Module extends IModule>(_this: IModule, name: string, event: "after", callback: (module: Module | string) => void | Promise<void>, options?: {optional?: boolean}): this;
	onInitialize<Module extends IModule>(_this: IModule, name: string, event: InitializeEvent, callback: ((module: Module) => void | Promise<void>) | ((module: Module | string) => void | Promise<void>), options?: {optional?: boolean}) {
		const callbacks = event === "before" ? this.beforeCallbacks : this.afterCallbacks;
		const list = callbacks.get(name) ?? [];
		const storedCallback = callback as unknown as BeforeInitializeCallback | AfterInitializeCallback;
		list.push({owner: _this, callback: storedCallback});
		callbacks.set(name, list);

		const dependencies = this.registeredDependencies.get(_this.name) ?? new Map<string, boolean>();
		if (!dependencies.has(name))
			dependencies.set(name, options?.optional === true);
		this.registeredDependencies.set(_this.name, dependencies);

		if (event === "before" && this.processedBefore.has(name)) {
			const target = this.records.get(name)?.module;
			if (target != null)
				void this.invokeBeforeCallback({owner: _this, callback: storedCallback}, target);
		}
		else if (event === "after" && this.processedAfter.has(name)) {
			const target = this.records.get(name);
			void this.invokeAfterCallback({owner: _this, callback: storedCallback}, target?.status === "initialized" ? target.module : name);
		}

		return this;
	}

	setReadonlyFields<Obj extends object, Key extends keyof Obj>(obj: Obj, fields: Pick<Obj, Key>): Obj {
		for (const [key, value] of Object.entries(fields))
			Object.defineProperty(obj, key, {value, writable: true, enumerable: true, configurable: true});
		return obj;
	}

	async load() {
		if (this.loaded) return;
		this.loaded = true;
		this.instances.clear();

		const folders = fs.readdirSync("dist/modules", {withFileTypes: true})
			.filter(folder => folder.isDirectory())
			.sort((a, b) => a.name.localeCompare(b.name));

		for (const folder of folders) {
			if (fs.existsSync(`src/modules/${folder.name}/disabled`) || fs.existsSync(`dist/modules/${folder.name}/disabled`)) {
				this.disabledFolders.add(folder.name);
				this.failedFolders.set(folder.name, new Error(`Module in folder "${folder.name}" is disabled`));
				continue;
			}

			try {
				const instance = (await import(`./modules/${folder.name}/index.js`)).default as IModule;
				if (instance == null || typeof instance.name !== "string" || instance.name.length < 1)
					throw new Error(`Module in folder "${folder.name}" does not export a valid default module`);
				if (this.records.has(instance.name))
					throw new Error(`Module with name "${instance.name}" is already registered`);

				this.records.set(instance.name, {module: instance, folder: folder.name, status: "loaded"});
				this.folders.set(instance.name, folder.name);
				this.instances.add(instance);
			}
			catch(causedBy) {
				this.failedFolders.set(folder.name, causedBy);
				Core.log.error(`Loading module in folder "${folder.name}" failed`, {causedBy, args: {triedToRun: `import(./dist/modules/${folder.name}/index.js)`}});
			}
		}

		this.orderedRecords = this.makeInitializationOrder();
	}

	/** Loads module data and runs dependency setup before terminal commands are handled. */
	async prepare() {
		if (!this.loaded) await this.load();
		if (this.prepared) return;

		for (const record of this.orderedRecords) {
			if (record.status !== "loaded") continue;

			const dependencyFailure = this.getRequiredDependencyFailure(record.module);
			if (dependencyFailure != null) {
				await this.skip(record, dependencyFailure);
				continue;
			}

			record.status = "preparing";
			try {
				if (record.module.load != null)
					await record.module.load();
				await this.runBeforeCallbacks(record.module);
				if (record.status === "preparing")
					record.status = "prepared";
			}
			catch(causedBy) {
				await this.fail(record, "load_failed", causedBy);
			}
		}

		for (const [name] of this.failedFolders) {
			if (!this.records.has(name))
				await this.runAfterCallbacks(name, name);
		}
		for (const record of this.orderedRecords) {
			if (record.status === "failed")
				await this.runAfterCallbacks(record.module.name, record.module.name);
		}

		this.prepared = true;
	}

	async initialize() {
		if (!this.prepared) await this.prepare();
		if (this.initialized) return;
		this.initialized = true;

		for (const record of this.orderedRecords) {
			if (record.status !== "prepared") continue;

			const dependencyFailure = this.getRequiredDependencyFailure(record.module, true);
			if (dependencyFailure != null) {
				await this.skip(record, dependencyFailure);
				continue;
			}

			record.status = "initializing";
			try {
				Core.emit("beforeModuleInitialize", record.module);
				if (record.module.initialize != null)
					await record.module.initialize();
				record.status = "initialized";
				this.instances.add(record.module);
				await this.runAfterCallbacks(record.module.name, record.module);
			}
			catch(causedBy) {
				await this.fail(record, "initialization_failed", causedBy);
			}
		}

		this.logInitializationSummary();
	}

	logInitializationSummary() {
		const initializedModules = this.orderedRecords
			.filter(record => record.status === "initialized")
			.map(record => record.module.name);
		if (initializedModules.length > 0)
			Core.log.info(`${initializedModules.length} modules initialized`, {args: {modules: initializedModules.join(", ")}});
		else
			Core.log.warn("No modules to initialize");
	}

	protected getDependencies(module: IModule): ModuleDependency[] {
		const result = new Map<string, ModuleDependency>();
		for (const dependency of module.dependencies ?? [])
			result.set(dependency.name, dependency);

		for (const [name, optional] of this.registeredDependencies.get(module.name) ?? [])
			if (!result.has(name)) result.set(name, {name, optional});

		return Array.from(result.values());
	}

	protected makeInitializationOrder() {
		const result: ModuleRecord[] = [];
		const visited = new Set<string>();
		const visiting = new Map<string, number>();
		const stack: string[] = [];

		const visit = (name: string) => {
			if (visited.has(name)) return;
			const cycleStart = visiting.get(name);
			if (cycleStart != null) {
				const cycle = [...stack.slice(cycleStart), name].join(" -> ");
				Core.log.error(`Circular module dependency detected`, {causedBy: cycle});
				for (const cycleName of stack.slice(cycleStart)) {
					const cycleRecord = this.records.get(cycleName);
					if (cycleRecord != null) {
						cycleRecord.status = "failed";
						cycleRecord.error = new Error(`Circular module dependency: ${cycle}`);
						this.instances.delete(cycleRecord.module);
					}
				}
				return;
			}

			const record = this.records.get(name);
			if (record == null) return;
			visiting.set(name, stack.length);
			stack.push(name);
			for (const dependency of this.getDependencies(record.module))
				visit(dependency.name);
			stack.pop();
			visiting.delete(name);
			visited.add(name);
			result.push(record);
		};

		for (const name of this.records.keys()) visit(name);
		return result;
	}

	protected getRequiredDependencyFailure(module: IModule, requireInitialized = false): ModuleInitializationFailure | undefined {
		for (const dependency of this.getDependencies(module)) {
			if (dependency.optional) continue;
			const record = this.records.get(dependency.name);
			if (record == null)
				return {name: dependency.name, status: this.disabledFolders.has(dependency.name) ? "disabled" : "dependency_failed", causedBy: this.failedFolders.get(dependency.name) ?? new Error(`Module "${dependency.name}" was not loaded`)};
			if (record.status === "failed" || record.status === "skipped")
				return {name: dependency.name, status: "dependency_failed", causedBy: record.error};
			if (requireInitialized && record.status !== "initialized")
				return {name: dependency.name, status: "dependency_failed", causedBy: new Error(`Module "${dependency.name}" was not initialized`)};
		}
	}

	protected async runBeforeCallbacks(module: IModule) {
		if (this.processedBefore.has(module.name)) return;
		this.processedBefore.add(module.name);
		for (const callback of this.beforeCallbacks.get(module.name) ?? [])
			await this.invokeBeforeCallback(callback, module);
	}

	protected async runAfterCallbacks(name: string, result: IModule | string) {
		if (this.processedAfter.has(name)) return;
		this.processedAfter.add(name);
		Core.emit("afterModuleInitialize", result);

		for (const callback of this.afterCallbacks.get(name) ?? [])
			await this.invokeAfterCallback(callback, result);
	}

	protected async invokeBeforeCallback(callback: InitializeCallback, module: IModule) {
		const ownerRecord = this.records.get(callback.owner.name);
		if (ownerRecord?.status === "failed" || ownerRecord?.status === "skipped") return;
		try {
			await (callback.callback as BeforeInitializeCallback)(module);
		}
		catch(causedBy) {
			if (ownerRecord != null)
				await this.fail(ownerRecord, "load_failed", causedBy);
			else
				throw causedBy;
		}
	}

	protected async invokeAfterCallback(callback: InitializeCallback, module: IModule | string) {
		const ownerRecord = this.records.get(callback.owner.name);
		if (ownerRecord?.status === "failed" || ownerRecord?.status === "skipped") return;
		try {
			await (callback.callback as AfterInitializeCallback)(module);
		}
		catch(causedBy) {
			if (ownerRecord != null)
				await this.fail(ownerRecord, "initialization_failed", causedBy);
			else
				Core.log.error(`Module initialization callback failed`, {causedBy});
		}
	}

	protected async fail(record: ModuleRecord, status: Extract<ModuleInitializationFailure["status"], "load_failed" | "initialization_failed">, causedBy: unknown) {
		if (record.status === "failed" || record.status === "skipped") return;
		record.status = "failed";
		record.error = causedBy;
		this.instances.delete(record.module);
		Core.log.error(`${status === "load_failed" ? "Loading" : "Initializing"} module "${record.module.name}" failed`, {causedBy});
		await this.runAfterCallbacks(record.module.name, record.module.name);
	}

	protected async skip(record: ModuleRecord, dependencyFailure: ModuleInitializationFailure) {
		if (record.status === "failed" || record.status === "skipped") return;
		record.status = "skipped";
		record.error = dependencyFailure.causedBy;
		this.instances.delete(record.module);
		Core.log.error(`Module "${record.module.name}" was skipped`, {causedBy: `Required module "${dependencyFailure.name}" is unavailable`});
		await this.runAfterCallbacks(record.module.name, record.module.name);
	}
}

export default new Modules();

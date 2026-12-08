import Core from "./index.js";
import { BaseData } from "./data.js";

import fs from "fs";

export interface IModule {
	readonly name: string;
	readonly doNotAutoAdd?: true;
	readonly data?: BaseData;
	readonly log?: ReturnType<typeof Core.log.makeFunctions>;

	initialize?(): Promise<void>;
}

/** key is module name */
export class Modules {
	readonly instances: Set<IModule> = new Set();
	readonly folders: Map<string, string> = new Map();

	is<Module extends IModule>(module: IModule, name: string): module is Module {
		return module.name === name;
	}

	onInitialize<Module extends IModule>(_this: IModule, name: string, _event: "before", callback: (module: Module) => void): this;
	onInitialize<Module extends IModule>(_this: IModule, name: string, _event: "after", callback: (module: Module | string) => void): this;
	onInitialize<Module extends IModule>(_this: IModule, name: string, _event: "before" | "after", callback: (module: Module | string) => void) {
		const event = `${_event}ModuleInitialize` as const;
		const parentCallback = _event === "before" ?
			(module: IModule) => {
				if (this.is<Module>(module, name)) {
					Core.off(event, parentCallback);
					callback(module);
				}
			}
		:
			(module: IModule | string) => {
				if (typeof module === "string" ? module === name : this.is<Module>(module, name)) {
					Core.off(event, parentCallback);
					callback(module as Module | string);
				}
			};
		Core.on(event, parentCallback);
		return this;
	}

	setReadonlyFields<Obj extends object, Key extends keyof Obj>(obj: Obj, fields: Pick<Obj, Key>): Obj {
		for (const [key, value] of Object.entries(fields))
			Object.defineProperty(obj, key, {value, writable: true, enumerable: true, configurable: true});
		return obj;
	}

	async load() {
		for (const folder of fs.readdirSync("dist/modules", {withFileTypes: true})) {
			if (fs.existsSync(`src/modules/${folder.name}/disabled`) || fs.existsSync(`dist/modules/${folder.name}/disabled`)) continue;
			try {
				const instance: IModule = (await import(`./modules/${folder.name}/index.js`)).default;
				if (!instance.doNotAutoAdd) this.instances.add(instance);
				this.folders.set(instance.name, folder.name);
			} catch(causedBy) {
				Core.log.error(`Loading module in folder "${folder.name}" failed`, {causedBy, args: {triedToRun: `import(./dist/modules/${folder.name}/index.js)`}});
				continue;
			}
		}
	}

	async initialize() {
		for (const instance of this.instances) {
			if (instance.initialize == null) continue;

			Core.emit("beforeModuleInitialize", instance);
			try {
				await instance.initialize!();
				Core.emit("afterModuleInitialize", instance);
			} catch(causedBy) {
				Core.log.error(`Initializing module "${instance.name}" failed`, {causedBy});
				this.instances.delete(instance);
				Core.emit("afterModuleInitialize", instance.name);
			}
		}

		const moduleNames = Array.from(this.instances.values()).map(i => i.name);
		if (moduleNames.length > 0)
			Core.log.info(`${moduleNames.length} modules initialized`, {args: {modules: moduleNames.join(", ")}});
		else
			Core.log.warn(`No modules to initialize`);
	}
}
export default new Modules();
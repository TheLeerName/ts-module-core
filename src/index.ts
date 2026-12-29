import FilesController from "./files.js";
import * as LogController from "./log.js";
import ModulesController, { type IModule } from "./modules.js";
import TerminalCommands from "./terminal-commands.js";

import hD from "humanize-duration";
import { EventEmitter } from "node:events";

interface CoreEvents {
	/**
	 * Calls on fully initialized system
	 * 
	 * TIP: constructor of modules calls before running terminal commands
	 */
	initialized: () => void;
	beforeModuleInitialize: (module: IModule) => void;
	afterModuleInitialize: (module: IModule | string) => void;
}

export class Core extends EventEmitter {
	readonly name = "core" as const;
	readonly version = "";
	readonly directory = (() => {
		let directory = import.meta.dirname.replaceAll("\\", "/");
		directory = directory.substring(0, directory.lastIndexOf("/"));
		return directory;
	})();

	readonly fs = FilesController;
	readonly log = LogController;
	readonly modules = ModulesController;
	readonly terminalCommands = TerminalCommands;
	readonly onExit: (() => Promise<void>)[] = [];

	humanizeDuration(n: number) {
		return hD(n, {language: "ru", units: ["d", "h", "m", "s", "ms"]});
	}

	async initialize() {
		this.log.initialize();
		this.log.info(`Running version ${this.version}`);

		await this.modules.load();
		await this.modules.prepare();
		this.log.releaseStoppedTerminalOutput();

		if (await TerminalCommands.run()) {
			this.modules.logInitializationSummary();
			await this.exit(0);
			return;
		}

		await this.modules.initialize();
		this.emit("initialized");
	}

	async exit(code?: string | number) {
		for (const func of this.onExit) await func();
		return process.exit(code);
	}

	errorToString(err: any) {
		if (err instanceof Error) {
			let str = "";
			if (err.name !== "Error")
				str += `${err.name}: `;
			str += err.message;
			return str;
		}
		else
			return `${err}`;
	}

	override once<EventName extends keyof CoreEvents>(eventName: EventName, listener: CoreEvents[EventName]) {
		return super.once(eventName, listener);
	}
	override prependOnceListener<EventName extends keyof CoreEvents>(eventName: EventName, listener: CoreEvents[EventName]) {
		return super.prependOnceListener(eventName, listener);
	}
	override on<EventName extends keyof CoreEvents>(eventName: EventName, listener: CoreEvents[EventName]) {
		return super.on(eventName, listener);
	}
	override prependListener<EventName extends keyof CoreEvents>(eventName: EventName, listener: CoreEvents[EventName]) {
		return super.prependListener(eventName, listener);
	}
	override off<EventName extends keyof CoreEvents>(eventName: EventName, listener: CoreEvents[EventName]) {
		return super.off(eventName, listener);
	}
	override emit<EventName extends keyof CoreEvents>(eventName: EventName, ...args: Parameters<CoreEvents[EventName]>) {
		return super.emit(eventName, ...args);
	}
}
export default new Core();

export * from "./counter.js";
export * from "./data.js";
export * from "./log.js";
export * from "./modules.js";
export * from "./tasks.js";
export * from "./terminal-commands.js";
export * from "./types.js";

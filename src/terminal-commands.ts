import readline, { type ReadLineOptions } from "node:readline/promises";

export type TerminalCommand = TerminalCommand.Default | TerminalCommand.WithReadlineInterface;
export namespace TerminalCommand {
	export interface Default {
		type: "DEFAULT";
		name: string;
		callback: (args: string[]) => Promise<boolean>;
	}
	export function isDefault(cmd: TerminalCommand): cmd is TerminalCommand.Default {
		return cmd.type === "DEFAULT";
	}

	export interface WithReadlineInterface {
		type: "WITH_READLINE_INTERFACE";
		name: string;
		callback: (args: string[], rl: readline.Interface) => Promise<boolean>;
		readlineInterfaceOptions?: Partial<ReadLineOptions>;
	}
	export function isWithReadlineInterface(cmd: TerminalCommand): cmd is TerminalCommand.WithReadlineInterface {
		return cmd.type === "WITH_READLINE_INTERFACE";
	}
}

export class TerminalCommands extends Map<string, TerminalCommand> {
	wasExecuted = false;

	/**
	 * @param callback If returns `false`, app will continue functioning after callback
	 * @param readlineInterfaceOptions.input If `undefined` will use `process.stdin`
	 * @param readlineInterfaceOptions.output If `undefined`, will use `process.stdout`
	 */
	registerWithReadlineInterface(name: string, callback: TerminalCommand.WithReadlineInterface["callback"], readlineInterfaceOptions?: Partial<ReadLineOptions>) {
		const cmd = {type: "WITH_READLINE_INTERFACE", name, callback, readlineInterfaceOptions} as TerminalCommand.WithReadlineInterface;
		this.set(name, cmd);
		return cmd;
	}

	/**
	 * Works exactly like `set()`, but returns `this` for chaining
	 * @param callback If returns `false`, app will continue functioning after callback
	 */
	register(name: string, callback: TerminalCommand.Default["callback"]) {
		const cmd = {type: "DEFAULT", name, callback} as TerminalCommand.Default;
		this.set(name, cmd);
		return cmd;
	}

	async run() {
		const argv = process.argv.slice(2);
		if (argv.length > 0) {
			for (const [name, cmd] of this.entries()) {
				if (argv[0] === name) {
					this.wasExecuted = true;
					if (TerminalCommand.isWithReadlineInterface(cmd)) {
						const rl = readline.createInterface({input: process.stdin, output: process.stdout});
						const result = await cmd.callback(argv.slice(name.length + 1), rl);
						rl.close();
						return result;
					}
					return await cmd.callback(argv.slice(name.length + 1));
				}
			}

			console.log(`${argv[0]}: unknown command`);
			return true;
		}

		this.clear(); // cuz we dont need commands in runtime
		return false;
	}
}
export default new TerminalCommands();
export { default as readline, type ReadLineOptions, Readline } from "node:readline/promises";
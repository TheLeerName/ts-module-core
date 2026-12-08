import Core from "./index.js";

export interface ModuleLogFunctions {
	info: ModuleLogFunctionInfo;
	verbose: ModuleLogFunctionVerbose;
	warn: ModuleLogFunctionWarn;
	error: ModuleLogFunctionError;
	fatal: ModuleLogFunctionFatal;
}
export type ModuleLogFunctionInfo = (msg: any, options?: {args?: Record<string, any>, module?: string, ignoreNextStacks?: number, dontPrint?: keyof Message}) => void;
export type ModuleLogFunctionVerbose = (msg: any, options?: {args?: Record<string, any>, module?: string, ignoreNextStacks?: number}) => void;
export type ModuleLogFunctionWarn = (msg: any, options?: {args?: Record<string, any>, causedBy?: any, module?: string, ignoreNextStacks?: number, dontPrint?: keyof Message}) => void;
export type ModuleLogFunctionError = (msg: any, options?: {args?: Record<string, any>, causedBy?: any, module?: string, ignoreNextStacks?: number, dontPrint?: keyof Message}) => void;
export type ModuleLogFunctionFatal = (msg: any, options?: {args?: Record<string, any>, causedBy?: any, module?: string, ignoreNextStacks?: number, dontPrint?: keyof Message, errorCode?: number}) => Promise<never>;

export function makeFunctions(moduleName: string): ModuleLogFunctions {
	return {
		info: (msg, options) => {
			if (!options)
				options = {};
			options.ignoreNextStacks = options.ignoreNextStacks ? options.ignoreNextStacks : 2;
			return info(msg, { args: options.args, module: options.module ?? moduleName, ignoreNextStacks: options.ignoreNextStacks, dontPrint: options.dontPrint });
		},
		verbose: (msg, options) => {
			if (!options)
				options = {};
			options.ignoreNextStacks = options.ignoreNextStacks ? options.ignoreNextStacks : 2;
			return verbose(msg, { args: options.args, module: options.module ?? moduleName, ignoreNextStacks: options.ignoreNextStacks });
		},
		warn: (msg, options) => {
			if (!options)
				options = {};
			options.ignoreNextStacks = options.ignoreNextStacks ? options.ignoreNextStacks : 2;
			return warn(msg, { args: options.args, causedBy: options.causedBy, module: options.module ?? moduleName, ignoreNextStacks: options.ignoreNextStacks, dontPrint: options.dontPrint });
		},
		error: (msg, options) => {
			if (!options)
				options = {};
			options.ignoreNextStacks = options.ignoreNextStacks ? options.ignoreNextStacks : (msg instanceof Error || options.causedBy instanceof Error ? 0 : 2);
			return error(msg, { args: options.args, module: options.module ?? moduleName, causedBy: options.causedBy, ignoreNextStacks: options.ignoreNextStacks, dontPrint: options.dontPrint });
		},
		fatal: async(msg, options) => {
			if (!options)
				options = {};
			options.ignoreNextStacks = options.ignoreNextStacks ? options.ignoreNextStacks : (msg instanceof Error || options.causedBy instanceof Error ? 0 : 2);
			return fatal(msg, { args: options.args, module: options.module ?? moduleName, causedBy: options.causedBy, ignoreNextStacks: options.ignoreNextStacks, dontPrint: options.dontPrint, errorCode: options.errorCode });
		}
	};
}

interface Message {
	terminal?: string;
	file?: string;
}
type MessageType = "VERBOSE" | "INFO" | "WARN" | "ERROR" | "FATAL";

function addStringToMessage(message: Message, str: string, ignore?: keyof Message) {
	if (message.terminal != null && ignore !== "terminal")
		message.terminal += str;
	if (message.file != null && ignore !== "file")
		message.file += str;
}

function addTimeToMessage(message: Message, date: Date, ignore?: keyof Message) {
	const time = {h: formatDigit(date.getUTCHours()), m: formatDigit(date.getUTCMinutes()), s: formatDigit(date.getUTCSeconds()), ms: formatDigit(date.getUTCMilliseconds())};
	if (message.terminal != null && ignore !== "terminal")
		message.terminal += `[\x1b[34m${time.h}:${time.m}:${time.s}.${time.ms}\x1b[0m] `;
	if (message.file != null && ignore !== "file")
		message.file += `[${time.h}:${time.m}:${time.s}.${time.ms}] `;
}

function addTypeToMessage(message: Message, type: MessageType, ignore?: keyof Message) {
	if (message.terminal != null && ignore !== "terminal") {
		if (type === "WARN" || type === "ERROR" || type === "FATAL") {
			const colorID = type === "WARN" ? 33 : 31;
			message.terminal += `[\x1b[${colorID}m${type}\x1b[0m] `;
		}
		else
			message.terminal += `[${type}] `;
	}

	if (message.file != null && ignore !== "file")
		message.file += `[${type}] `;
}

function addNameToMessage(message: Message, moduleName: string, ignore?: keyof Message) {
	if (message.terminal != null && ignore !== "terminal")
		message.terminal += `[\x1b[36m${moduleName}\x1b[0m] `;
	if (message.file != null && ignore !== "file")
		message.file += `[${latestStackFilePart}] `;
}

function addCausedByToMessage(message: Message, type: MessageType, causedBy: any | undefined, ignore?: keyof Message) {
	if (causedBy != null) {
		if (message.terminal != null && ignore !== "terminal")
			message.terminal += `\nCaused by: \x1b[${type === "WARN" ? 33 : 31}m${Core.errorToString(causedBy)}\x1b[0m`;
		if (message.file != null && ignore !== "file")
			message.file += `\nCaused by: ${Core.errorToString(causedBy)}`;
	}
}

function addArgsToMessage(message: Message, args: Record<string, any> | undefined, ignore?: keyof Message) {
	if (args) {
		const hasTerminal = message.terminal != null && ignore !== "terminal";
		const hasFile = message.file != null && ignore !== "file";
		for (let [k, v] of Object.entries(args)) {
			if (v === undefined) continue;

			let stringifiedV: string | undefined;
			if (hasTerminal) {
				if (typeof v === "string")
					message.terminal += `\n    ${k}: \x1b[32m${v}\x1b[0m`;
				else if (typeof v === "symbol")
					message.terminal += `\n    ${k}: \x1b[32m${String(v)}\x1b[0m`;
				else if (typeof v === "bigint" || typeof v === "number" || typeof v === "boolean")
					message.terminal += `\n    ${k}: \x1b[33m${v}\x1b[0m`;
				else {
					stringifiedV ??= JSON.stringify(v);
					message.terminal += `\n    ${k}: ${stringifiedV}`;
				}
			}
			if (hasFile) {
				stringifiedV ??= JSON.stringify(v);
				message.file         += `\n    ${k}: ${stringifiedV}`;
			}
		}
	}
	return message;
}

function addStackTraceToMessage(message: Message, ignore?: keyof Message) {
	if (message.terminal != null && ignore !== "terminal")
		message.terminal += `\n${latestStackTrace}`;
	if (message.file != null && ignore !== "file")
		message.file += `\n${latestStackTrace}`;
}

function outputMessage(message: Message, moduleName: string, ignore?: keyof Message) {
	if (message.terminal != null && ignore !== "terminal") {
		if (stopTerminalOutput)
			terminalOutput.push(message.terminal);
		else
			process.stdout.write(message.terminal);
	}
	if (message.file != null && ignore !== "file")
		Core.fs.append(getLogFilePath(moduleName), message.file);
}

export function verbose(msg: any, options?: {args?: Record<string, any>, module?: string, ignoreNextStacks?: number}) {
	options ??= {};
	options.module ??= Core.name;
	ignoreNextStacks = options.ignoreNextStacks ?? 1;
	new Error().stack;

	// only file is used here
	const message: Message = {file: ""};
	addTimeToMessage(message, new Date());
	addTypeToMessage(message, "VERBOSE");
	addNameToMessage(message, options.module);
	addStringToMessage(message, `${msg}`);
	addArgsToMessage(message, options.args);
	//addStackTraceToMessage(message, "terminal"); // remove 2nd argument for printing stacks to terminal
	addStringToMessage(message, "\n");
	outputMessage(message, options.module);
}

export function info(msg: any, options?: {args?: Record<string, any>, module?: string, ignoreNextStacks?: number, dontPrint?: keyof Message}) {
	options ??= {};
	options.module ??= Core.name;
	ignoreNextStacks = options.ignoreNextStacks ?? 1;
	new Error().stack;

	const message: Message = {file: "", terminal: ""};
	addTimeToMessage(message, new Date());
	addTypeToMessage(message, "INFO");
	addNameToMessage(message, options.module);
	addStringToMessage(message, `${msg}`);
	addArgsToMessage(message, options.args);
	//addStackTraceToMessage(message, "terminal"); // remove 2nd argument for printing stacks to terminal
	addStringToMessage(message, "\n");
	outputMessage(message, options.module, options.dontPrint);
}

export function warn(msg: any, options?: {args?: Record<string, any>, causedBy?: any, module?: string, ignoreNextStacks?: number, dontPrint?: keyof Message}) {
	options ??= {};
	options.module ??= Core.name;
	ignoreNextStacks = options.ignoreNextStacks ?? 1;
	new Error().stack;

	const message: Message = {file: "", terminal: ""};
	addTimeToMessage(message, new Date());
	addTypeToMessage(message, "WARN");
	addNameToMessage(message, options.module);
	addStringToMessage(message, `${msg}`);
	addArgsToMessage(message, options.args);
	addCausedByToMessage(message, "WARN", options.causedBy);
	//addStackTraceToMessage(message, "terminal"); // remove 2nd argument for printing stacks to terminal
	addStringToMessage(message, "\n");
	outputMessage(message, options.module, options.dontPrint);
}

export function error(msg: any, options?: {args?: Record<string, any>, causedBy?: any, module?: string, ignoreNextStacks?: number, dontPrint?: keyof Message}) {
	options ??= {};
	options.module ??= Core.name;

	const message: Message = {file: "", terminal: ""};
	addTimeToMessage(message, new Date());
	addTypeToMessage(message, "ERROR");

	// script file path & log message
	let stack: string | undefined;
	let causedBy = options.causedBy instanceof Error ? options.causedBy : (msg instanceof Error ? msg : null);
	if (causedBy instanceof Error) {
		ignoreNextStacks = options.ignoreNextStacks ?? 0;
		stack = causedBy.stack;
		addNameToMessage(message, options.module);
		addStringToMessage(message, `${msg}`);

		const fields = Object.getOwnPropertyNames(causedBy);
		fields.splice(fields.indexOf("message"), 1);
		if (fields.includes("stack")) fields.splice(fields.indexOf("stack"), 1);
		if (!options.args) options.args = {};
		for (let k of fields) {
			while (true) {
				if (options.args[k]) k = `_${k}`;
				else break;
			}
			options.args[k] = (causedBy as any)[k];
		}
	}
	else {
		ignoreNextStacks = options.ignoreNextStacks ?? 1;
		stack = new Error().stack;
		addNameToMessage(message, options.module);
		addStringToMessage(message, `${msg}`);
	}

	addArgsToMessage(message, options.args);
	addCausedByToMessage(message, "ERROR", options.causedBy);
	addStackTraceToMessage(message, "terminal"); // remove 2nd argument for printing stacks to terminal
	addStringToMessage(message, "\n");
	outputMessage(message, options.module, options.dontPrint);
}

export function fatal(msg: any, options?: {args?: Record<string, any>, causedBy?: any, module?: string, ignoreNextStacks?: number, dontPrint?: keyof Message, errorCode?: number}) {
	options ??= {};
	options.module ??= Core.name;

	const message = { file: "", terminal: "" };
	addTimeToMessage(message, new Date());
	addTypeToMessage(message, "FATAL");

	// script file path & log message
	let stack: string | undefined;
	let causedBy = options.causedBy instanceof Error ? options.causedBy : (msg instanceof Error ? msg : null);
	if (causedBy instanceof Error) {
		ignoreNextStacks = options.ignoreNextStacks ?? 0;
		stack = causedBy.stack;
		addNameToMessage(message, options.module);
		addStringToMessage(message, `${msg}`);

		const fields = Object.getOwnPropertyNames(causedBy);
		fields.splice(fields.indexOf("message"), 1);
		if (fields.includes("stack")) fields.splice(fields.indexOf("stack"), 1);
		if (!options.args) options.args = {};
		for (let k of fields) {
			while (true) {
				if (options.args[k]) k = `_${k}`;
				else break;
			}
			options.args[k] = (causedBy as any)[k];
		}
	}
	else {
		ignoreNextStacks = options.ignoreNextStacks ?? 1;
		stack = new Error().stack;
		addNameToMessage(message, options.module);
		addStringToMessage(message, `${msg}`);
	}

	addArgsToMessage(message, options.args);
	addCausedByToMessage(message, "FATAL", options.causedBy);
	addStackTraceToMessage(message);
	addStringToMessage(message, "\n");
	outputMessage(message, options.module, options.dontPrint);
	return Core.exit(options.errorCode ?? 1);
}

let stopTerminalOutput: boolean = true;
const terminalOutput: string[] = [];

export function releaseStoppedTerminalOutput() {
	if (!stopTerminalOutput) return;
	stopTerminalOutput = false;
	while(terminalOutput.length > 0) {
		process.stdout.write(terminalOutput.shift()!);
	}
}

const FileName = "latest.log" as const;
let ignoreNextStacks: number | undefined = undefined;
let latestStackTrace: string = "";
let latestStackFilePart: string;

export function initialize() {
	// stylize Error.stack
	Error.prepareStackTrace = (error, stacks) => {
		let i = 0;
		if (ignoreNextStacks) {
			i = ignoreNextStacks;
			ignoreNextStacks = undefined;
		}

		let filePart: string | undefined = formatStackFilePart(stacks[i] ?? stacks[0]);
		latestStackFilePart = filePart;

		let message = `Stack trace:`;
		for (; i < stacks.length; i++) {
			const s = stacks[i];

			// formatting line, looks like this: at <class_name>.<method_name>(<script_filepath>:<line_number>:<column_number>)
			message += `\n    at `;

			// inserting class and method name
			const typeName = s.getTypeName();
			const functionName = s.getFunctionName();
			const methodName = s.getMethodName();
			if (functionName) {
				if (methodName)
					message += `${typeName}.${functionName}`;
				else
					message += functionName;
			} else // if (methodName)
				message += `${typeName}.${methodName ?? "<anonymous>"}`;

			// inserting script file path, line and column number
			
			if (!filePart) filePart = formatStackFilePart(s);
			message += `(${filePart})`;
			filePart = undefined;
		}
		latestStackTrace = message;
		return `${error.name}: ${error.message}\n\n${message}`;
	};

	process.on("uncaughtException", causedBy => {
		Core.log.releaseStoppedTerminalOutput();
		fatal("Uncaught exception occurred", {causedBy, errorCode: 1});
	});
}

function formatStackFilePart(stack: NodeJS.CallSite) {
	let part = "";

	const filePath = stack.getFileName();
	if (filePath) {
		part = filePath.replaceAll("\\", "/");
		if (part.startsWith("file:///"))
			part = part.substring(8);
		if (!/^\w:\//.test(part))
			part = `/${part}`;
		if (part.startsWith(Core.directory))
			part = "." + part.substring(Core.directory.length);
	}

	const lineNumber = stack.getLineNumber();
	if (lineNumber) {
		part += `:${lineNumber}`;
		const columnNumber = stack.getColumnNumber();
		if (columnNumber)
			part += `:${columnNumber}`;
	}

	return part;
}

function formatDigit(n: number, count: number = 2) {
	count -= 1;
	if (n < Math.pow(10, count)) {
		let str = "";
		for (let i = 0; i < count; i++) str += "0";
		return `${str}${n}`;
	}
	return `${n}`;
}

function formatDateToLogFileName(date: Date) {
	return `${`${date.getUTCFullYear()}`.substring(2)}-${formatDigit(date.getUTCMonth() + 1)}-${formatDigit(date.getUTCDate())}.log`;
}

let currentPreviousFileName: string;
function checkIfAnotherDayBegins(path: string) {
	if (!currentPreviousFileName) {
		let stat;
		try {
			stat = Core.fs.stat(path);
		}
		catch(e) {
			if (e.code === "ENOENT") {
				Core.fs.write(path, "");
				stat = Core.fs.stat(path);
			}
			else
				throw e;
		}
		currentPreviousFileName = formatDateToLogFileName(new Date(stat.atimeMs));
	}

	const previousFileName = formatDateToLogFileName(new Date());
	const result = currentPreviousFileName !== previousFileName;
	if (result) {
		currentPreviousFileName = previousFileName;
		return previousFileName;
	}
	
	return undefined;
}

function getLogFilePath(moduleName: string) {
	const path = `${moduleName}/${FileName}`;

	const previousFileName = checkIfAnotherDayBegins(path);
	if (previousFileName) {
		const content = Core.fs.read(path);
		if (content.length > 0) {
			Core.fs.write(`${moduleName}/${previousFileName}`, content);
		}
	}

	return path;
}
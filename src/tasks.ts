import Core from "./index.js";

export interface TaskControllerOptions {
	/** In millis, default is **10000** */
	timeout?: number;
	/** In millis, used only if `parallel` is **false**, default is **0** */
	delayBetweenTasks?: number;
	/** Default is **false** */
	parallel?: boolean;
	/** Max count of concurrent tasks, used only if `parallel` is **true**, default is **10** */
	maxConcurrent?: number;
}

export interface Task {
	func: (signal: AbortSignal) => Promise<any>;
	resolve: (value: any) => void;
	reject: (reason?: any) => void;
	controller: AbortController;
}

export class TaskController {
	readonly timeout: number;
	readonly delayBetweenTasks: number;
	readonly parallel: boolean;
	readonly maxConcurrent: number;

	readonly taskQueue: string[] = [];
	readonly tasks: Record<string, Task> = {};

	protected isProcessing: boolean = false;
	protected activeTasks: number = 0;

	constructor(options: TaskControllerOptions = {}) {
		this.timeout = options.timeout ?? 10000;
		this.delayBetweenTasks = options.delayBetweenTasks ?? 0;
		this.parallel = options.parallel ?? false;
		this.maxConcurrent = options.maxConcurrent ?? 10;
	}

	async queue<Result>(id: string, func: (signal: AbortSignal) => Promise<Result>, prepend = false): Promise<Result> {
		return await new Promise<Result>((resolve, reject) => {
			const existingTask = this.tasks[id];
			if (existingTask) {
				Core.log.warn(`Task superseded by new task`, { args: { id } });

				const oldResolve = existingTask.resolve;
				const oldReject = existingTask.reject;

				// several promises with same id will get same result after resolve
				existingTask.func = func;
				existingTask.resolve = (result) => {
					oldResolve(result);
					resolve(result);
				};
				existingTask.reject = (reason) => {
					oldReject(reason);
					reject(reason);
				};
				return;
			}

			Core.log.verbose(`Task queued`, { args: { id } });
			this.tasks[id] = {func, resolve, reject, controller: new AbortController()};

			if (prepend)
				this.taskQueue.unshift(id);
			else
				this.taskQueue.push(id);

			this.processQueue();
		});
	}

	protected processQueue() {
		if (this.taskQueue.length < 1) {
			this.isProcessing = false;
			return;
		}

		if (!this.parallel && this.isProcessing) return;
		if (this.parallel && this.activeTasks >= this.maxConcurrent) return;

		const id = this.taskQueue.shift()!;
		this.executeTask(id);
		this.processQueue();
	}

	protected async executeTask(id: string) {
		const task = this.tasks[id];
		if (!task) return;

		this.isProcessing = true;
		this.activeTasks++;

		Core.log.verbose(`Task started`, { args: { id } });

		try {
			const promises: Promise<any>[] = [];
			if (this.timeout > 0)
				promises.push(new Promise<never>((_, reject) => {
					setTimeout(() => reject(new Error("queue_timeout")), this.timeout);
				}));
			promises.push(task.func(task.controller.signal));
			const result = await Promise.race(promises);

			task.resolve(result);
			delete this.tasks[id];
			Core.log.verbose(`Task ended successfully`, { args: { id } });
		} catch(error) {
			if (error instanceof Error && error.message === "queue_timeout") {
				Core.log.warn(`Task timeout, readding to queue`, { args: { id } });
				task.controller.abort();
				this.taskQueue.unshift(id);
			} else {
				Core.log.error(`Task failed`, { args: { id, error } });
				task.reject(error);
				delete this.tasks[id];
			}
		} finally {
			this.activeTasks--;
			if (!this.parallel && this.delayBetweenTasks > 0)
				await new Promise((resolve) => setTimeout(resolve, this.delayBetweenTasks));
			this.isProcessing = false;
			this.processQueue();
		}
	}
}
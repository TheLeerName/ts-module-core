export class Counter {
	time: number;

	constructor() {
		this.time = this.reset();
	}

	reset() {
		return this.time = Date.now();
	}
	stamp() {
		return Date.now() - this.time;
	}
}
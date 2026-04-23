import * as p from "@clack/prompts";

export type Spinner = {
	start: (msg: string) => void;
	stop: (msg?: string, code?: number) => void;
	message: (msg: string) => void;
};

const NOOP: Spinner = {
	start: () => {},
	stop: () => {},
	message: () => {},
};

export function makeSpinner(opts: {
	json?: boolean;
	quiet?: boolean;
}): Spinner {
	if (opts.json || opts.quiet || !process.stdout.isTTY) return NOOP;
	const spin = p.spinner();
	return {
		start: (msg) => spin.start(msg),
		stop: (msg) => spin.stop(msg),
		message: (msg) => spin.message(msg),
	};
}

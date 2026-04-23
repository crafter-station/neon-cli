const useColor =
	process.stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== "dumb";

export type OutputMode = "human" | "json";

export function detectMode(opts: { json?: boolean }): OutputMode {
	if (opts.json) return "json";
	if (!process.stdout.isTTY) return "json";
	return "human";
}

const ansi =
	(code: string) =>
	(s: string): string =>
		useColor ? `\x1b[${code}m${s}\x1b[0m` : s;

export const bold = ansi("1");
export const dim = ansi("2");
export const italic = ansi("3");
export const red = ansi("31");
export const green = ansi("32");
export const yellow = ansi("33");
export const blue = ansi("34");
export const magenta = ansi("35");
export const cyan = ansi("36");
export const gray = ansi("90");

export const hex =
	(hexCode: string) =>
	(s: string): string => {
		if (!useColor) return s;
		const h = hexCode.replace("#", "");
		const r = parseInt(h.slice(0, 2), 16);
		const g = parseInt(h.slice(2, 4), 16);
		const b = parseInt(h.slice(4, 6), 16);
		return `\x1b[38;2;${r};${g};${b}m${s}\x1b[0m`;
	};

export const neonGreen = hex("#00E599");
export const neonCyan = hex("#5BE0E6");
export const neonViolet = hex("#9D5BE5");

export function emit(
	value: unknown,
	opts: { json?: boolean } = {},
	human?: (value: unknown) => void,
): void {
	const mode = detectMode(opts);
	if (mode === "json") {
		process.stdout.write(`${JSON.stringify(value)}\n`);
		return;
	}
	if (human) {
		human(value);
		return;
	}
	if (typeof value === "string") {
		process.stdout.write(`${value}\n`);
		return;
	}
	process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

export function note(msg: string): void {
	process.stderr.write(`${msg}\n`);
}

export type NextStep = { command: string; description: string };

export function emitNextSteps(
	steps: NextStep[],
	opts: { json?: boolean } = {},
): void {
	if (steps.length === 0) return;
	if (detectMode(opts) === "json") {
		process.stderr.write(`${JSON.stringify({ nextSteps: steps })}\n`);
		return;
	}
	process.stderr.write("\n");
	process.stderr.write(`${dim("next steps")}\n`);
	for (const s of steps) {
		process.stderr.write(
			`  ${dim("→")} ${bold(s.command)}  ${dim(s.description)}\n`,
		);
	}
}

export function reportError(
	label: string,
	err: unknown,
	opts: { json?: boolean } = {},
): void {
	const message = err instanceof Error ? err.message : String(err);
	if (detectMode(opts) === "json") {
		process.stderr.write(`${JSON.stringify({ error: { label, message } })}\n`);
		return;
	}
	process.stderr.write(`${red(label)} ${dim("—")} ${message}\n`);
}

export function echoCommand(opts: { json?: boolean }): void {
	if (opts.json || !process.stdout.isTTY) return;
	const args = process.argv.slice(2).join(" ");
	process.stderr.write(`${dim(`$ neon ${args}`)}\n`);
}

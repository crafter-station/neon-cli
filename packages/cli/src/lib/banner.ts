import { bold, dim, hex } from "./output.js";

const neon = hex("#00E599");
const cyan = hex("#5BE0E6");

export function printBanner(version: string): void {
	const lines = [
		"  ███╗   ██╗███████╗ ██████╗ ███╗   ██╗",
		"  ████╗  ██║██╔════╝██╔═══██╗████╗  ██║",
		"  ██╔██╗ ██║█████╗  ██║   ██║██╔██╗ ██║",
		"  ██║╚██╗██║██╔══╝  ██║   ██║██║╚██╗██║",
		"  ██║ ╚████║███████╗╚██████╔╝██║ ╚████║",
		"  ╚═╝  ╚═══╝╚══════╝ ╚═════╝ ╚═╝  ╚═══╝",
	];
	process.stdout.write("\n");
	for (const l of lines) process.stdout.write(`${neon(l)}\n`);
	process.stdout.write(
		`  ${cyan(bold("neon"))} ${dim(`cli v${version} · agent-friendly usage & metrics`)}\n\n`,
	);
}

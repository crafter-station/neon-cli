import { pad, visibleLength } from "./format.js";
import { dim } from "./output.js";

export type Column = {
	key: string;
	header: string;
	align?: "left" | "right";
};

export function renderTable(
	columns: Column[],
	rows: Record<string, string>[],
): string {
	const widths = columns.map((c) => {
		let w = visibleLength(c.header);
		for (const r of rows) {
			const v = r[c.key] ?? "";
			w = Math.max(w, visibleLength(v));
		}
		return w;
	});
	const headerLine = columns
		.map((c, i) => dim(pad(c.header, widths[i] ?? 0, c.align)))
		.join("  ");
	const sep = dim(columns.map((_, i) => "─".repeat(widths[i] ?? 0)).join("  "));
	const body = rows
		.map((r) =>
			columns
				.map((c, i) => pad(r[c.key] ?? "", widths[i] ?? 0, c.align))
				.join("  "),
		)
		.join("\n");
	return `${headerLine}\n${sep}\n${body}`;
}

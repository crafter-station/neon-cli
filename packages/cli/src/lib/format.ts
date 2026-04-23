import { dim, gray, green, red, yellow } from "./output.js";

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB", "PB"];

export function fmtBytes(n: number | undefined | null): string {
	if (n === undefined || n === null || Number.isNaN(n)) return dim("—");
	if (n === 0) return `0 ${dim("B")}`;
	const sign = n < 0 ? "-" : "";
	let v = Math.abs(n);
	let i = 0;
	while (v >= 1024 && i < BYTE_UNITS.length - 1) {
		v /= 1024;
		i++;
	}
	const decimals = i === 0 || v >= 100 ? 0 : v >= 10 ? 1 : 2;
	return `${sign}${v.toFixed(decimals)} ${dim(BYTE_UNITS[i] ?? "B")}`;
}

export function fmtBytesMonth(n: number | undefined | null): string {
	if (n === undefined || n === null) return dim("—");
	return `${fmtBytes(n)}${dim("·mo")}`;
}

export function fmtComputeUnitHours(
	seconds: number | undefined | null,
): string {
	if (seconds === undefined || seconds === null) return dim("—");
	const hours = seconds / 3600;
	const decimals = hours >= 100 ? 0 : hours >= 10 ? 1 : 2;
	return `${hours.toFixed(decimals)} ${dim("CU·h")}`;
}

export function fmtSeconds(n: number | undefined | null): string {
	if (n === undefined || n === null) return dim("—");
	if (n < 60) return `${n.toFixed(0)} ${dim("s")}`;
	if (n < 3600) return `${(n / 60).toFixed(1)} ${dim("min")}`;
	if (n < 86400) return `${(n / 3600).toFixed(1)} ${dim("h")}`;
	return `${(n / 86400).toFixed(1)} ${dim("d")}`;
}

export function fmtNumber(n: number | undefined | null): string {
	if (n === undefined || n === null) return dim("—");
	return n.toLocaleString("en-US");
}

export function fmtDate(s: string | undefined | null): string {
	if (!s) return dim("—");
	const d = new Date(s);
	if (Number.isNaN(d.getTime())) return dim("—");
	return d.toISOString().slice(0, 10);
}

export function fmtDateTime(s: string | undefined | null): string {
	if (!s) return dim("—");
	const d = new Date(s);
	if (Number.isNaN(d.getTime())) return dim("—");
	return d.toISOString().replace("T", " ").slice(0, 16);
}

export function fmtRelative(s: string | undefined | null): string {
	if (!s) return dim("—");
	const d = new Date(s).getTime();
	if (Number.isNaN(d)) return dim("—");
	const diff = (Date.now() - d) / 1000;
	if (diff < 60) return `${Math.round(diff)}s ago`;
	if (diff < 3600) return `${Math.round(diff / 60)}m ago`;
	if (diff < 86400) return `${Math.round(diff / 3600)}h ago`;
	if (diff < 86400 * 30) return `${Math.round(diff / 86400)}d ago`;
	return fmtDate(s);
}

const BAR_CHARS = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉", "█"];

export function bar(value: number, max: number, width = 20): string {
	if (max <= 0 || value <= 0) return dim("·".repeat(width));
	const ratio = Math.max(0, Math.min(1, value / max));
	const filled = ratio * width;
	const full = Math.floor(filled);
	const partial = Math.round((filled - full) * 8);
	const tail = partial > 0 && full < width ? (BAR_CHARS[partial] ?? "") : "";
	const empty = Math.max(0, width - full - (tail ? 1 : 0));
	return green("█".repeat(full)) + green(tail) + gray("·".repeat(empty));
}

export function colorByThreshold(pct: number, s: string): string {
	if (pct >= 0.9) return red(s);
	if (pct >= 0.7) return yellow(s);
	return green(s);
}

export function truncate(s: string, max: number): string {
	if (s.length <= max) return s;
	return `${s.slice(0, max - 1)}…`;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escape sequences are exactly what we need to strip for visible-width calculation.
const ANSI_RE = /\x1b\[[0-9;]*m/g;

export function pad(
	s: string,
	width: number,
	align: "left" | "right" = "left",
): string {
	const visible = s.replace(ANSI_RE, "");
	const diff = Math.max(0, width - visible.length);
	const filler = " ".repeat(diff);
	return align === "right" ? filler + s : s + filler;
}

export function visibleLength(s: string): number {
	return s.replace(ANSI_RE, "").length;
}

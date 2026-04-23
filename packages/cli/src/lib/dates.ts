import type { Granularity } from "./api.js";

export function startOfMonthUtc(d = new Date()): Date {
	return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 0, 0, 0, 0));
}

export function nowUtc(): Date {
	return new Date();
}

export function isoZ(d: Date): string {
	return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function parseRange(opts: {
	from?: string;
	to?: string;
	last?: string;
	granularity: Granularity;
}): { from: string; to: string } {
	const to = opts.to ? new Date(opts.to) : nowUtc();
	if (opts.from) {
		return { from: isoZ(new Date(opts.from)), to: isoZ(to) };
	}
	if (opts.last) {
		const ms = parseDuration(opts.last);
		return { from: isoZ(new Date(to.getTime() - ms)), to: isoZ(to) };
	}
	return { from: isoZ(startOfMonthUtc(to)), to: isoZ(to) };
}

export function parseDuration(s: string): number {
	const m = /^(\d+)\s*(h|d|w|mo)$/.exec(s.trim());
	if (!m) throw new Error(`bad duration: ${s} (use 24h, 7d, 4w, 3mo)`);
	const n = Number(m[1]);
	switch (m[2]) {
		case "h":
			return n * 3600 * 1000;
		case "d":
			return n * 86400 * 1000;
		case "w":
			return n * 7 * 86400 * 1000;
		case "mo":
			return n * 30 * 86400 * 1000;
		default:
			throw new Error(`bad duration: ${s}`);
	}
}

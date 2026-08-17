import {
	afterEach,
	beforeEach,
	describe,
	expect,
	setSystemTime,
	test,
} from "bun:test";
import {
	bar,
	colorByThreshold,
	fmtBytes,
	fmtBytesMonth,
	fmtComputeUnitHours,
	fmtDate,
	fmtDateTime,
	fmtNumber,
	fmtRelative,
	fmtSeconds,
	pad,
	truncate,
	visibleLength,
} from "./format.js";
import { green, red, yellow } from "./output.js";

/** Strip ANSI SGR sequences so assertions target visible text. */
function stripAnsi(s: string): string {
	// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escape sequences are exactly what we need to strip for visible-text assertions.
	return s.replace(/\x1b\[[0-9;]*m/g, "");
}

describe("fmtBytes", () => {
	test('undefined/null/NaN → "—"', () => {
		expect(stripAnsi(fmtBytes(undefined))).toBe("—");
		expect(stripAnsi(fmtBytes(null))).toBe("—");
		expect(stripAnsi(fmtBytes(Number.NaN))).toBe("—");
	});

	test('0 → "0 B"', () => {
		expect(stripAnsi(fmtBytes(0))).toBe("0 B");
	});

	test('1 → "1 B"', () => {
		expect(stripAnsi(fmtBytes(1))).toBe("1 B");
	});

	test('1023 → "1023 B"', () => {
		expect(stripAnsi(fmtBytes(1023))).toBe("1023 B");
	});

	test('1024 → "1.00 KB" (i>0 and v<10 → 2 decimals)', () => {
		expect(stripAnsi(fmtBytes(1024))).toBe("1.00 KB");
	});

	test('1_572_864 → "1.50 MB" (1.5 MiB; toFixed(2) from decimals rule)', () => {
		// Rule: i === 0 || v >= 100 ? 0 : v >= 10 ? 1 : 2 → here i=2, v=1.5 → 2 decimals.
		expect(stripAnsi(fmtBytes(1_572_864))).toBe("1.50 MB");
	});

	test('-2048 → "-2.00 KB"', () => {
		expect(stripAnsi(fmtBytes(-2048))).toBe("-2.00 KB");
	});
});

describe("fmtBytesMonth", () => {
	test('null → "—"', () => {
		expect(stripAnsi(fmtBytesMonth(null))).toBe("—");
	});

	test('1024 → "1.00 KB·mo"', () => {
		expect(stripAnsi(fmtBytesMonth(1024))).toBe("1.00 KB·mo");
	});
});

describe("fmtComputeUnitHours", () => {
	test('null → "—"', () => {
		expect(stripAnsi(fmtComputeUnitHours(null))).toBe("—");
	});

	test('3600 → "1.00 CU·h" (hours < 10 → 2 decimals)', () => {
		expect(stripAnsi(fmtComputeUnitHours(3600))).toBe("1.00 CU·h");
	});
});

describe("fmtSeconds", () => {
	test('30 → "30 s"', () => {
		expect(stripAnsi(fmtSeconds(30))).toBe("30 s");
	});

	test('59 → "59 s"', () => {
		expect(stripAnsi(fmtSeconds(59))).toBe("59 s");
	});

	test('60 → "1.0 min"', () => {
		expect(stripAnsi(fmtSeconds(60))).toBe("1.0 min");
	});

	test('3599 → "60.0 min" (3599/60 toFixed(1) rounds)', () => {
		expect(stripAnsi(fmtSeconds(3599))).toBe("60.0 min");
	});

	test('3600 → "1.0 h"', () => {
		expect(stripAnsi(fmtSeconds(3600))).toBe("1.0 h");
	});

	test('86399 → "24.0 h" (86399/3600 toFixed(1) rounds)', () => {
		expect(stripAnsi(fmtSeconds(86399))).toBe("24.0 h");
	});

	test('86400 → "1.0 d"', () => {
		expect(stripAnsi(fmtSeconds(86400))).toBe("1.0 d");
	});
});

describe("fmtNumber", () => {
	test('undefined → "—"', () => {
		expect(stripAnsi(fmtNumber(undefined))).toBe("—");
	});

	test('12345.67 → "12,345.67"', () => {
		expect(fmtNumber(12345.67)).toBe("12,345.67");
	});

	test('0 → "0"', () => {
		expect(fmtNumber(0)).toBe("0");
	});
});

describe("fmtDate", () => {
	test('"2026-04-30T06:00:00.000Z" → "2026-04-30"', () => {
		expect(fmtDate("2026-04-30T06:00:00.000Z")).toBe("2026-04-30");
	});

	test('invalid "nope" → "—"', () => {
		expect(stripAnsi(fmtDate("nope"))).toBe("—");
	});

	test('null → "—"', () => {
		expect(stripAnsi(fmtDate(null))).toBe("—");
	});
});

describe("fmtDateTime", () => {
	test('"2026-04-30T06:05:00.000Z" → "2026-04-30 06:05"', () => {
		expect(fmtDateTime("2026-04-30T06:05:00.000Z")).toBe("2026-04-30 06:05");
	});
});

describe("fmtRelative", () => {
	beforeEach(() => {
		setSystemTime(new Date("2026-04-30T06:00:00.000Z"));
	});

	afterEach(() => {
		setSystemTime();
	});

	test('30s ago → "30s ago"', () => {
		expect(fmtRelative("2026-04-30T05:59:30.000Z")).toBe("30s ago");
	});

	test('5 min → "5m ago"', () => {
		expect(fmtRelative("2026-04-30T05:55:00.000Z")).toBe("5m ago");
	});

	test('3 h → "3h ago"', () => {
		expect(fmtRelative("2026-04-30T03:00:00.000Z")).toBe("3h ago");
	});

	test('2 d → "2d ago"', () => {
		expect(fmtRelative("2026-04-28T06:00:00.000Z")).toBe("2d ago");
	});

	test('40 d → "2026-03-21" (fmtDate fallback past 30d)', () => {
		expect(fmtRelative("2026-03-21T06:00:00.000Z")).toBe("2026-03-21");
	});

	test('invalid → "—"', () => {
		expect(stripAnsi(fmtRelative("nope"))).toBe("—");
		expect(stripAnsi(fmtRelative(null))).toBe("—");
	});
});

describe("bar", () => {
	test("value 0 or max<=0 → width of · dots", () => {
		const empty = stripAnsi(bar(0, 10, 20));
		expect(empty).toBe("·".repeat(20));
		expect(empty.length).toBe(20);

		const badMax = stripAnsi(bar(5, 0, 12));
		expect(badMax).toBe("·".repeat(12));
		expect(badMax.length).toBe(12);
	});

	test("value == max → full blocks", () => {
		const full = stripAnsi(bar(10, 10, 20));
		expect(full).toBe("█".repeat(20));
		expect(full.length).toBe(20);
	});

	test("value > max → clamped (same as max)", () => {
		expect(stripAnsi(bar(100, 10, 20))).toBe(stripAnsi(bar(10, 10, 20)));
	});

	test("ratio 0.5 with width 20 → exactly 10 blocks + 10 dots", () => {
		// filled = 10 exactly → no partial tail; empty = 10.
		const visible = stripAnsi(bar(5, 10, 20));
		expect(visible).toBe(`${"█".repeat(10)}${"·".repeat(10)}`);
		expect(visible.length).toBe(20);
	});

	test("never exceeds width visible chars", () => {
		const cases: Array<[number, number, number]> = [
			[0, 10, 20],
			[5, 10, 20],
			[10, 10, 20],
			[15, 10, 7],
			[1, 3, 15],
			[2, 3, 15], // may include a partial block char
		];
		for (const [value, max, width] of cases) {
			expect(stripAnsi(bar(value, max, width)).length).toBeLessThanOrEqual(
				width,
			);
		}
	});
});

describe("colorByThreshold", () => {
	test("0.95 → red (strip ANSI equals input)", () => {
		const s = "95%";
		const out = colorByThreshold(0.95, s);
		expect(stripAnsi(out)).toBe(s);
		expect(out).toBe(red(s));
	});

	test("0.8 → yellow", () => {
		const s = "80%";
		const out = colorByThreshold(0.8, s);
		expect(stripAnsi(out)).toBe(s);
		expect(out).toBe(yellow(s));
	});

	test("0.5 → green", () => {
		const s = "50%";
		const out = colorByThreshold(0.5, s);
		expect(stripAnsi(out)).toBe(s);
		expect(out).toBe(green(s));
	});

	test("boundary 0.9 → red (>=)", () => {
		expect(colorByThreshold(0.9, "x")).toBe(red("x"));
	});

	test("boundary 0.7 → yellow (>=)", () => {
		expect(colorByThreshold(0.7, "x")).toBe(yellow("x"));
	});
});

describe("truncate", () => {
	test('"abc" max 5 → "abc"', () => {
		expect(truncate("abc", 5)).toBe("abc");
	});

	test('"abcdef" max 5 → "abcd…"', () => {
		expect(truncate("abcdef", 5)).toBe("abcd…");
	});

	test('max 0 with non-empty string does not throw (current: slice(0, -1)+"…")', () => {
		// Current formula: `${s.slice(0, max - 1)}…` → slice(0, -1) keeps all but last char.
		// Suspected bug: callers expecting "" or "…" for max<=0 get a near-full string + ellipsis.
		expect(() => truncate("abcdef", 0)).not.toThrow();
		expect(truncate("abcdef", 0)).toBe("abcde…");
	});
});

describe("pad", () => {
	test("left align pads on the right", () => {
		expect(pad("hi", 5)).toBe("hi   ");
		expect(pad("hi", 5, "left")).toBe("hi   ");
	});

	test("right align pads on the left", () => {
		expect(pad("hi", 5, "right")).toBe("   hi");
	});

	test("pad respects ANSI (visible width)", () => {
		const padded = pad(green("x"), 3);
		expect(visibleLength(padded)).toBe(3);
		expect(stripAnsi(padded)).toBe("x  ");
	});

	test("width smaller than string → no truncation", () => {
		expect(pad("hello", 3)).toBe("hello");
	});
});

describe("visibleLength", () => {
	test("strips ANSI correctly", () => {
		expect(visibleLength("\x1b[32mhello\x1b[0m")).toBe(5);
	});
});

import { describe, expect, test } from "bun:test";
import {
	bytesToGb,
	fmtUsd,
	fmtUsd4,
	PLANS,
	type PlanName,
	secondsToCuHours,
} from "./pricing.js";

describe("bytesToGb", () => {
	test("0 → 0", () => {
		expect(bytesToGb(0)).toBe(0);
	});

	test("1_000_000_000 → 1 (decimal GB)", () => {
		expect(bytesToGb(1_000_000_000)).toBe(1);
	});

	test("500_000_000 → 0.5", () => {
		expect(bytesToGb(500_000_000)).toBe(0.5);
	});

	test("2.5e9 → 2.5", () => {
		expect(bytesToGb(2.5e9)).toBe(2.5);
	});

	test("negative -1e9 → -1", () => {
		expect(bytesToGb(-1e9)).toBe(-1);
	});
});

describe("secondsToCuHours", () => {
	test("0 → 0", () => {
		expect(secondsToCuHours(0)).toBe(0);
	});

	test("3600 → 1", () => {
		expect(secondsToCuHours(3600)).toBe(1);
	});

	test("90 → 0.025", () => {
		expect(secondsToCuHours(90)).toBe(0.025);
	});

	test("7_200 → 2", () => {
		expect(secondsToCuHours(7_200)).toBe(2);
	});
});

describe("fmtUsd", () => {
	test('0 → "$0.00"', () => {
		expect(fmtUsd(0)).toBe("$0.00");
	});

	test('1.234 → "$1.23"', () => {
		expect(fmtUsd(1.234)).toBe("$1.23");
	});

	test('12.3456 → "$12.35" (toFixed rounds)', () => {
		expect(fmtUsd(12.3456)).toBe("$12.35");
	});

	test('-0.5 → "-$0.50"', () => {
		expect(fmtUsd(-0.5)).toBe("-$0.50");
	});

	test('999.999 → "$1000.00"', () => {
		expect(fmtUsd(999.999)).toBe("$1000.00");
	});
});

describe("fmtUsd4", () => {
	test('0.0001 → "$0.0001"', () => {
		expect(fmtUsd4(0.0001)).toBe("$0.0001");
	});

	test('0.00004 → "$0.0000"', () => {
		expect(fmtUsd4(0.00004)).toBe("$0.0000");
	});

	test('-1.5 → "-$1.5000"', () => {
		expect(fmtUsd4(-1.5)).toBe("-$1.5000");
	});
});

describe("PLANS table", () => {
	const names = Object.keys(PLANS) as PlanName[];

	test("exactly 4 plans: free/launch/scale/business", () => {
		expect(names.sort()).toEqual(
			(["business", "free", "launch", "scale"] as PlanName[]).sort(),
		);
		expect(names).toHaveLength(4);
	});

	test("free plan is all zeros with publicTransferIncludedGb 5", () => {
		expect(PLANS.free).toEqual({
			plan: "free",
			displayName: "Free",
			computeUsdPerCuHour: 0,
			rootStorageUsdPerGbMonth: 0,
			childStorageUsdPerGbMonth: 0,
			instantRestoreUsdPerGbMonth: 0,
			publicTransferIncludedGb: 5,
			publicTransferUsdPerGb: 0,
			extraBranchUsdPerMonth: 0,
		});
	});

	test("launch/scale/business share paid rates", () => {
		for (const name of ["launch", "scale", "business"] as const) {
			const p = PLANS[name];
			expect(p.computeUsdPerCuHour).toBe(0.106);
			expect(p.rootStorageUsdPerGbMonth).toBe(0.35);
			expect(p.childStorageUsdPerGbMonth).toBe(0.35);
			expect(p.instantRestoreUsdPerGbMonth).toBe(0.2);
			expect(p.publicTransferUsdPerGb).toBe(0.1);
			expect(p.extraBranchUsdPerMonth).toBe(1.5);
		}
	});

	test("publicTransferIncludedGb strictly increasing 5 < 100 < 1000 < 5000", () => {
		expect(PLANS.free.publicTransferIncludedGb).toBe(5);
		expect(PLANS.launch.publicTransferIncludedGb).toBe(100);
		expect(PLANS.scale.publicTransferIncludedGb).toBe(1000);
		expect(PLANS.business.publicTransferIncludedGb).toBe(5000);
		expect(PLANS.free.publicTransferIncludedGb).toBeLessThan(
			PLANS.launch.publicTransferIncludedGb,
		);
		expect(PLANS.launch.publicTransferIncludedGb).toBeLessThan(
			PLANS.scale.publicTransferIncludedGb,
		);
		expect(PLANS.scale.publicTransferIncludedGb).toBeLessThan(
			PLANS.business.publicTransferIncludedGb,
		);
	});

	test("no NaN anywhere in the table", () => {
		for (const name of names) {
			const plan = PLANS[name];
			for (const [key, value] of Object.entries(plan)) {
				if (typeof value === "number") {
					expect(Number.isNaN(value), `${name}.${key}`).toBe(false);
				}
			}
		}
	});
});

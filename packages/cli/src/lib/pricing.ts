// Public Neon plan rates as of April 2026.
// Source: https://neon.com/pricing — please verify before relying on these for accounting.
export type PlanName = "free" | "launch" | "scale" | "business";

export type PlanRates = {
	plan: PlanName;
	displayName: string;
	computeUsdPerCuHour: number;
	rootStorageUsdPerGbMonth: number;
	childStorageUsdPerGbMonth: number;
	instantRestoreUsdPerGbMonth: number;
	publicTransferIncludedGb: number;
	publicTransferUsdPerGb: number;
	extraBranchUsdPerMonth: number;
};

export const PLANS: Record<PlanName, PlanRates> = {
	free: {
		plan: "free",
		displayName: "Free",
		computeUsdPerCuHour: 0,
		rootStorageUsdPerGbMonth: 0,
		childStorageUsdPerGbMonth: 0,
		instantRestoreUsdPerGbMonth: 0,
		publicTransferIncludedGb: 5,
		publicTransferUsdPerGb: 0,
		extraBranchUsdPerMonth: 0,
	},
	launch: {
		plan: "launch",
		displayName: "Launch",
		computeUsdPerCuHour: 0.106,
		rootStorageUsdPerGbMonth: 0.35,
		childStorageUsdPerGbMonth: 0.35,
		instantRestoreUsdPerGbMonth: 0.2,
		publicTransferIncludedGb: 100,
		publicTransferUsdPerGb: 0.1,
		extraBranchUsdPerMonth: 1.5,
	},
	scale: {
		plan: "scale",
		displayName: "Scale",
		computeUsdPerCuHour: 0.106,
		rootStorageUsdPerGbMonth: 0.35,
		childStorageUsdPerGbMonth: 0.35,
		instantRestoreUsdPerGbMonth: 0.2,
		publicTransferIncludedGb: 1000,
		publicTransferUsdPerGb: 0.1,
		extraBranchUsdPerMonth: 1.5,
	},
	business: {
		plan: "business",
		displayName: "Business",
		computeUsdPerCuHour: 0.106,
		rootStorageUsdPerGbMonth: 0.35,
		childStorageUsdPerGbMonth: 0.35,
		instantRestoreUsdPerGbMonth: 0.2,
		publicTransferIncludedGb: 5000,
		publicTransferUsdPerGb: 0.1,
		extraBranchUsdPerMonth: 1.5,
	},
};

// Neon bills storage in decimal GB (1 GB = 1e9 bytes), matching cloud-industry convention.
export const BYTES_PER_GB_DECIMAL = 1_000_000_000;

export function bytesToGb(bytes: number): number {
	return bytes / BYTES_PER_GB_DECIMAL;
}

export function secondsToCuHours(seconds: number): number {
	return seconds / 3600;
}

export function fmtUsd(n: number): string {
	const sign = n < 0 ? "-" : "";
	return `${sign}$${Math.abs(n).toFixed(2)}`;
}

export function fmtUsd4(n: number): string {
	const sign = n < 0 ? "-" : "";
	return `${sign}$${Math.abs(n).toFixed(4)}`;
}

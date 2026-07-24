import {
	type ConsumptionMetric,
	getConsumptionHistoryPerProject,
	listOrganizations,
	listProjects,
	type ProjectConsumption,
} from "./lib/api.js";
import { PLANS, type PlanName, bytesToGb, secondsToCuHours } from "./lib/pricing.js";

const planKey = (process.argv[2] ?? "launch") as PlanName;
const plan = PLANS[planKey];

const METRICS: ConsumptionMetric[] = [
	"compute_unit_seconds",
	"root_branch_bytes_month",
	"child_branch_bytes_month",
	"instant_restore_bytes_month",
	"public_network_transfer_bytes",
	"extra_branches_month",
];

function sum(p: ProjectConsumption, metric: ConsumptionMetric): number {
	let v = 0;
	for (const period of p.periods)
		for (const tf of period.consumption)
			for (const m of tf.metrics) if (m.metric_name === metric) v += m.value;
	return v;
}

// previous full month UTC
const now = new Date();
const y = now.getUTCFullYear();
const m = now.getUTCMonth(); // 0-indexed = previous month
const from = new Date(Date.UTC(m === 0 ? y - 1 : y, m === 0 ? 11 : m - 1, 1)).toISOString();
const to = new Date(Date.UTC(y, m, 1)).toISOString();

const orgs = await listOrganizations().catch(() => []);
const projList = await listProjects().catch(() => []);
const orgId =
	orgs[0]?.id ??
	projList.map((p) => p.org_id).find((x): x is string => Boolean(x));
const nameById = new Map(projList.map((p) => [p.id, p.name]));

const res = await getConsumptionHistoryPerProject({
	from,
	to,
	granularity: "monthly",
	metrics: METRICS,
	orgId,
});

const rows = (res.projects ?? []).map((p) => {
	const cuH = secondsToCuHours(sum(p, "compute_unit_seconds"));
	const rootGb = bytesToGb(sum(p, "root_branch_bytes_month"));
	const childGb = bytesToGb(sum(p, "child_branch_bytes_month"));
	const restoreGb = bytesToGb(sum(p, "instant_restore_bytes_month"));
	const transferGb = bytesToGb(sum(p, "public_network_transfer_bytes"));
	const branches = sum(p, "extra_branches_month");

	const compute$ = cuH * plan.computeUsdPerCuHour;
	const storage$ =
		rootGb * plan.rootStorageUsdPerGbMonth +
		childGb * plan.childStorageUsdPerGbMonth +
		restoreGb * plan.instantRestoreUsdPerGbMonth;
	// transfer allowance is account-wide; approximate per-project as un-discounted
	const total$ = compute$ + storage$;
	return {
		name: nameById.get(p.project_id) ?? p.project_id,
		id: p.project_id,
		cuH,
		compute$,
		storage$,
		total$,
	};
});

rows.sort((a, b) => b.compute$ - a.compute$);

const usd = (n: number) => `$${n.toFixed(2)}`;
const pad = (s: string, n: number) => s.padEnd(n).slice(0, n);
const padL = (s: string, n: number) => s.padStart(n);

console.log(`\nbill per project (excl. branches) · ${from.slice(0, 7)} · ${plan.displayName} plan · org ${orgId}\n`);
console.log(
	`${pad("PROJECT", 22)}  ${padL("CU·h", 9)}  ${padL("COMPUTE", 9)}  ${padL("STORAGE", 9)}  ${padL("TOTAL", 9)}  SHARE`,
);
console.log("─".repeat(74));
const grand = rows.reduce((a, r) => a + r.total$, 0) || 1;
for (const r of rows) {
	if (r.total$ < 0.005) continue;
	console.log(
		`${pad(r.name, 22)}  ${padL(r.cuH.toFixed(2), 9)}  ${padL(usd(r.compute$), 9)}  ${padL(usd(r.storage$), 9)}  ${padL(usd(r.total$), 9)}  ${((r.total$ / grand) * 100).toFixed(1)}%`,
	);
}
console.log("─".repeat(74));
const tCompute = rows.reduce((a, r) => a + r.compute$, 0);
const tStorage = rows.reduce((a, r) => a + r.storage$, 0);
const tCuH = rows.reduce((a, r) => a + r.cuH, 0);
console.log(
	`${pad("TOTAL", 22)}  ${padL(tCuH.toFixed(2), 9)}  ${padL(usd(tCompute), 9)}  ${padL(usd(tStorage), 9)}  ${padL(usd(tCompute + tStorage), 9)}`,
);

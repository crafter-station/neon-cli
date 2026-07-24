import { readFile } from "node:fs/promises";
import type { Command } from "commander";
import {
	type ConsumptionMetric,
	getConsumptionHistoryPerProject,
	listOrganizations,
	listProjects,
	type ProjectConsumption,
} from "../lib/api.js";
import { isoZ } from "../lib/dates.js";
import { truncate } from "../lib/format.js";
import {
	bold,
	cyan,
	dim,
	echoCommand,
	emit,
	green,
	neonGreen,
	note,
	red,
	reportError,
	yellow,
} from "../lib/output.js";
import {
	bytesToGb,
	fmtUsd,
	fmtUsd4,
	PLANS,
	type PlanName,
	secondsToCuHours,
} from "../lib/pricing.js";
import { makeSpinner, type Spinner } from "../lib/spinner.js";
import { renderTable } from "../lib/table.js";

type Globals = { json?: boolean; quiet?: boolean; org?: string };

const INVOICE_METRICS: ConsumptionMetric[] = [
	"compute_unit_seconds",
	"root_branch_bytes_month",
	"child_branch_bytes_month",
	"instant_restore_bytes_month",
	"public_network_transfer_bytes",
	"private_network_transfer_bytes",
	"extra_branches_month",
];

function aggregate(
	projects: ProjectConsumption[],
	metric: ConsumptionMetric,
): number {
	let total = 0;
	for (const p of projects) {
		for (const period of p.periods) {
			for (const tf of period.consumption) {
				for (const m of tf.metrics) {
					if (m.metric_name === metric) total += m.value;
				}
			}
		}
	}
	return total;
}

function aggregatePerProject(
	projects: ProjectConsumption[],
	metric: ConsumptionMetric,
): { project_id: string; value: number }[] {
	return projects
		.map((p) => {
			let value = 0;
			for (const period of p.periods) {
				for (const tf of period.consumption) {
					for (const m of tf.metrics) {
						if (m.metric_name === metric) value += m.value;
					}
				}
			}
			return { project_id: p.project_id, value };
		})
		.sort((a, b) => b.value - a.value);
}

function previousMonthUtc(now = new Date()): { year: number; month: number } {
	const y = now.getUTCFullYear();
	const m = now.getUTCMonth(); // 0-indexed; previous month
	if (m === 0) return { year: y - 1, month: 12 };
	return { year: y, month: m };
}

function parseMonth(s: string): { year: number; month: number } {
	const m = /^(\d{4})-(\d{2})$/.exec(s);
	if (!m) throw new Error(`bad --month: ${s} (use YYYY-MM, e.g. 2026-03)`);
	const year = Number.parseInt(m[1] ?? "0", 10);
	const month = Number.parseInt(m[2] ?? "0", 10);
	if (month < 1 || month > 12) throw new Error(`bad month number: ${month}`);
	return { year, month };
}

function monthBounds(
	year: number,
	month: number,
): { from: string; to: string } {
	const from = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
	const to = new Date(
		Date.UTC(month === 12 ? year + 1 : year, month % 12, 1, 0, 0, 0, 0),
	);
	return { from: isoZ(from), to: isoZ(to) };
}

const MONTH_NAMES = [
	"january",
	"february",
	"march",
	"april",
	"may",
	"june",
	"july",
	"august",
	"september",
	"october",
	"november",
	"december",
];

function fmtMonth(year: number, month: number): string {
	return `${MONTH_NAMES[month - 1]} ${year}`;
}

async function resolveOrgIdSilent(): Promise<string | undefined> {
	try {
		const orgs = await listOrganizations();
		if (orgs.length === 1) return orgs[0]?.id;
	} catch {
		// org keys can't enumerate; fall through
	}
	try {
		const projects = await listProjects();
		const ids = Array.from(
			new Set(
				projects.map((p) => p.org_id).filter((x): x is string => Boolean(x)),
			),
		);
		if (ids.length === 1) return ids[0];
	} catch {
		// nothing we can do
	}
	return undefined;
}

type LineItem = {
	label: string;
	apiUsage: number;
	units: string;
	rate: number;
	billable: number;
	amount: number;
	invoiceUsage?: number;
	invoiceAmount?: number;
};

type ExpectedInvoice = {
	compute_cu_hours?: number;
	compute_amount?: number;
	root_storage_gb_month?: number;
	root_storage_amount?: number;
	child_storage_gb_month?: number;
	child_storage_amount?: number;
	instant_restore_gb_month?: number;
	instant_restore_amount?: number;
	public_transfer_gb?: number;
	public_transfer_amount?: number;
	extra_branches_month?: number;
	extra_branches_amount?: number;
	total?: number;
};

async function loadExpectedInvoice(opts: {
	expected?: string;
	expectedTotal?: string;
}): Promise<ExpectedInvoice> {
	const out: ExpectedInvoice = {};
	if (opts.expected) {
		const raw = await readFile(opts.expected, "utf8");
		const parsed = JSON.parse(raw) as Record<string, unknown>;
		// Strip private "_*" comment fields before assigning.
		for (const [k, v] of Object.entries(parsed)) {
			if (k.startsWith("_")) continue;
			(out as Record<string, unknown>)[k] = v;
		}
	}
	if (opts.expectedTotal) {
		out.total = Number.parseFloat(opts.expectedTotal);
	}
	return out;
}

function deltaCell(
	actual: number,
	invoice: number | undefined,
	fractional = 6,
): string {
	if (invoice === undefined) return dim("—");
	const diff = actual - invoice;
	const abs = Math.abs(diff);
	if (abs < 1e-6) return green("0");
	const pct = invoice === 0 ? 100 : (diff / invoice) * 100;
	const sign = diff > 0 ? "+" : "";
	const text = `${sign}${diff.toFixed(fractional)} (${sign}${pct.toFixed(2)}%)`;
	return diff > 0 ? red(text) : yellow(text);
}

function deltaUsdCell(actual: number, invoice: number | undefined): string {
	if (invoice === undefined) return dim("—");
	const diff = actual - invoice;
	const abs = Math.abs(diff);
	if (abs < 0.005) return green("$0.00");
	const sign = diff > 0 ? "+" : "";
	const text = `${sign}${fmtUsd(diff)}`;
	return diff > 0 ? red(text) : yellow(text);
}

export function registerInvoiceCommands(program: Command): void {
	program
		.command("invoice")
		.description(
			"verify a Neon invoice against the consumption API — compute, storage, transfer, branches",
		)
		.option(
			"--month <YYYY-MM>",
			"month to verify (default: previous full month UTC)",
		)
		.option("--plan <name>", "free | launch | scale | business", "launch")
		.option("--org <id>", "scope to a specific organization id")
		.option(
			"--expected <path>",
			"path to a JSON file with the expected invoice line items (see README)",
		)
		.option(
			"--expected-total <usd>",
			"expected invoice total in dollars (e.g. 38.38)",
		)
		.option("--by-project", "also break down compute by project")
		.action(
			async (opts: {
				month?: string;
				plan?: PlanName;
				org?: string;
				expected?: string;
				expectedTotal?: string;
				byProject?: boolean;
			}) => {
				const g = program.opts() as Globals;
				echoCommand(g);
				const spin = makeSpinner(g);
				const planKey = (opts.plan ?? "launch") as PlanName;
				const plan = PLANS[planKey];
				if (!plan) {
					reportError("✗ invoice failed", `unknown plan: ${planKey}`, g);
					process.exit(1);
				}
				const { year, month } = opts.month
					? parseMonth(opts.month)
					: previousMonthUtc();
				const { from, to } = monthBounds(year, month);
				let orgId = opts.org ?? g.org;
				spin.start(
					`fetching ${fmtMonth(year, month)} consumption ${dim("(monthly granularity)")}`,
				);
				try {
					if (!orgId) {
						orgId = await resolveOrgIdSilent();
						if (!orgId) {
							spin.stop(`${red("✗")} no org found`, 1);
							reportError(
								"✗ invoice failed",
								"could not resolve org_id automatically — pass --org <id>",
								g,
							);
							process.exit(1);
						}
					}
					const res = await getConsumptionHistoryPerProject({
						from,
						to,
						granularity: "monthly",
						metrics: INVOICE_METRICS,
						orgId,
					});
					const projects = res.projects ?? [];
					spin.stop(
						`${green("✓")} ${projects.length} project${projects.length === 1 ? "" : "s"}`,
					);

					// Aggregate
					const computeSec = aggregate(projects, "compute_unit_seconds");
					const rootBytesMonth = aggregate(projects, "root_branch_bytes_month");
					const childBytesMonth = aggregate(
						projects,
						"child_branch_bytes_month",
					);
					const restoreBytesMonth = aggregate(
						projects,
						"instant_restore_bytes_month",
					);
					const publicTransferBytes = aggregate(
						projects,
						"public_network_transfer_bytes",
					);
					const privateTransferBytes = aggregate(
						projects,
						"private_network_transfer_bytes",
					);
					const extraBranches = aggregate(projects, "extra_branches_month");

					const cuHours = secondsToCuHours(computeSec);
					const rootGbMonth = bytesToGb(rootBytesMonth);
					const childGbMonth = bytesToGb(childBytesMonth);
					const restoreGbMonth = bytesToGb(restoreBytesMonth);
					const publicTransferGb = bytesToGb(publicTransferBytes);
					const privateTransferGb = bytesToGb(privateTransferBytes);

					// Compute billable amounts (matching invoice line-item math).
					const computeAmt = cuHours * plan.computeUsdPerCuHour;
					const rootAmt = rootGbMonth * plan.rootStorageUsdPerGbMonth;
					const childAmt = childGbMonth * plan.childStorageUsdPerGbMonth;
					const restoreAmt = restoreGbMonth * plan.instantRestoreUsdPerGbMonth;
					const publicTransferBillableGb = Math.max(
						0,
						publicTransferGb - plan.publicTransferIncludedGb,
					);
					const publicTransferAmt =
						publicTransferBillableGb * plan.publicTransferUsdPerGb;
					const extraBranchesAmt = extraBranches * plan.extraBranchUsdPerMonth;

					const expected = await loadExpectedInvoice(opts);

					const lines: LineItem[] = [
						{
							label: "Compute (CU·h)",
							apiUsage: cuHours,
							units: "CU·h",
							rate: plan.computeUsdPerCuHour,
							billable: cuHours,
							amount: computeAmt,
							invoiceUsage: expected.compute_cu_hours,
							invoiceAmount: expected.compute_amount,
						},
						{
							label: "Storage (root branches)",
							apiUsage: rootGbMonth,
							units: "GB·mo",
							rate: plan.rootStorageUsdPerGbMonth,
							billable: rootGbMonth,
							amount: rootAmt,
							invoiceUsage: expected.root_storage_gb_month,
							invoiceAmount: expected.root_storage_amount,
						},
						{
							label: "Storage (child branches)",
							apiUsage: childGbMonth,
							units: "GB·mo",
							rate: plan.childStorageUsdPerGbMonth,
							billable: childGbMonth,
							amount: childAmt,
							invoiceUsage: expected.child_storage_gb_month,
							invoiceAmount: expected.child_storage_amount,
						},
						{
							label: "Instant restore storage",
							apiUsage: restoreGbMonth,
							units: "GB·mo",
							rate: plan.instantRestoreUsdPerGbMonth,
							billable: restoreGbMonth,
							amount: restoreAmt,
							invoiceUsage: expected.instant_restore_gb_month,
							invoiceAmount: expected.instant_restore_amount,
						},
						{
							label: `Public network transfer (>${plan.publicTransferIncludedGb} GB)`,
							apiUsage: publicTransferGb,
							units: "GB",
							rate: plan.publicTransferUsdPerGb,
							billable: publicTransferBillableGb,
							amount: publicTransferAmt,
							invoiceUsage: expected.public_transfer_gb,
							invoiceAmount: expected.public_transfer_amount,
						},
						{
							label: "Extra branches",
							apiUsage: extraBranches,
							units: "branch·mo",
							rate: plan.extraBranchUsdPerMonth,
							billable: extraBranches,
							amount: extraBranchesAmt,
							invoiceUsage: expected.extra_branches_month,
							invoiceAmount: expected.extra_branches_amount,
						},
					];
					const expectedTotal = lines.reduce((a, l) => a + l.amount, 0);

					if (g.json) {
						emit(
							{
								month: { year, month, from, to },
								plan: plan.plan,
								org_id: orgId,
								projects: projects.length,
								raw: {
									compute_unit_seconds: computeSec,
									root_branch_bytes_month: rootBytesMonth,
									child_branch_bytes_month: childBytesMonth,
									instant_restore_bytes_month: restoreBytesMonth,
									public_network_transfer_bytes: publicTransferBytes,
									private_network_transfer_bytes: privateTransferBytes,
									extra_branches_month: extraBranches,
								},
								lines: lines.map((l) => ({
									label: l.label,
									api_usage: l.apiUsage,
									units: l.units,
									rate_usd: l.rate,
									billable: l.billable,
									amount_usd: Number(l.amount.toFixed(4)),
									invoice_usage: l.invoiceUsage,
									invoice_amount_usd: l.invoiceAmount,
									delta_usage:
										l.invoiceUsage !== undefined
											? l.apiUsage - l.invoiceUsage
											: null,
									delta_amount_usd:
										l.invoiceAmount !== undefined
											? l.amount - l.invoiceAmount
											: null,
								})),
								expected_total_usd: Number(expectedTotal.toFixed(2)),
								invoice_total_usd: expected.total ?? null,
								delta_total_usd:
									expected.total !== undefined
										? Number((expectedTotal - expected.total).toFixed(2))
										: null,
								private_network_transfer_gb: privateTransferGb,
							},
							g,
						);
						return;
					}

					note("");
					note(
						`${neonGreen(bold("invoice verification"))}  ${dim(`· ${fmtMonth(year, month)} · ${plan.displayName} plan · org ${orgId}`)}`,
					);
					note(dim(`window  ${from}  →  ${to}`));
					note("");

					// Main table
					const hasInvoiceData = lines.some(
						(l) =>
							l.invoiceUsage !== undefined || l.invoiceAmount !== undefined,
					);
					const usageDecimals = (units: string) =>
						units === "CU·h" || units === "GB·mo" || units === "GB" ? 6 : 0;
					const cols = hasInvoiceData
						? [
								{ key: "line", header: "LINE" },
								{ key: "api", header: "API USAGE", align: "right" as const },
								{ key: "inv", header: "INVOICE", align: "right" as const },
								{ key: "deltaU", header: "Δ USAGE", align: "right" as const },
								{ key: "rate", header: "RATE", align: "right" as const },
								{ key: "amt", header: "EXPECTED", align: "right" as const },
								{ key: "invAmt", header: "INVOICED", align: "right" as const },
								{ key: "deltaA", header: "Δ $", align: "right" as const },
							]
						: [
								{ key: "line", header: "LINE" },
								{ key: "api", header: "API USAGE", align: "right" as const },
								{ key: "units", header: "UNITS", align: "right" as const },
								{ key: "rate", header: "RATE", align: "right" as const },
								{ key: "amt", header: "AMOUNT", align: "right" as const },
							];
					const rows: Record<string, string>[] = [];
					for (const l of lines) {
						const dec = usageDecimals(l.units);
						const usage = `${l.apiUsage.toFixed(dec)} ${dim(l.units)}`;
						if (hasInvoiceData) {
							rows.push({
								line: l.label,
								api: usage,
								inv:
									l.invoiceUsage !== undefined
										? `${l.invoiceUsage.toFixed(dec)} ${dim(l.units)}`
										: dim("—"),
								deltaU: deltaCell(l.apiUsage, l.invoiceUsage, dec),
								rate: fmtUsd4(l.rate),
								amt: fmtUsd(l.amount),
								invAmt:
									l.invoiceAmount !== undefined
										? fmtUsd(l.invoiceAmount)
										: dim("—"),
								deltaA: deltaUsdCell(l.amount, l.invoiceAmount),
							});
						} else {
							rows.push({
								line: l.label,
								api: usage,
								units: dim(l.units),
								rate: fmtUsd4(l.rate),
								amt: fmtUsd(l.amount),
							});
						}
					}

					// Totals row
					if (hasInvoiceData) {
						rows.push({
							line: bold("TOTAL"),
							api: "",
							inv: "",
							deltaU: "",
							rate: "",
							amt: bold(fmtUsd(expectedTotal)),
							invAmt:
								expected.total !== undefined
									? bold(fmtUsd(expected.total))
									: dim("—"),
							deltaA:
								expected.total !== undefined
									? deltaUsdCell(expectedTotal, expected.total)
									: dim("—"),
						});
					} else {
						rows.push({
							line: bold("TOTAL"),
							api: "",
							units: "",
							rate: "",
							amt: bold(fmtUsd(expectedTotal)),
						});
					}
					note(renderTable(cols, rows));

					if (privateTransferGb > 0) {
						note("");
						note(
							dim(
								`note  private_network_transfer: ${privateTransferGb.toFixed(6)} GB (not on the printed invoice line — Neon bundles or shows separately depending on plan)`,
							),
						);
					}

					if (opts.byProject) {
						const perProject = aggregatePerProject(
							projects,
							"compute_unit_seconds",
						);
						let nameById: Map<string, string> = new Map();
						try {
							const list = await listProjects(orgId);
							nameById = new Map(list.map((p) => [p.id, p.name]));
						} catch {
							// best-effort
						}
						note("");
						note(neonGreen(bold("compute by project")));
						const pCols = [
							{ key: "name", header: "PROJECT" },
							{ key: "id", header: "ID" },
							{ key: "cu", header: "CU·h", align: "right" as const },
							{ key: "amt", header: "AMOUNT", align: "right" as const },
							{ key: "share", header: "SHARE", align: "right" as const },
						];
						const totalSec = computeSec || 1;
						const pRows = perProject
							.filter((p) => p.value > 0)
							.map((p) => {
								const cu = secondsToCuHours(p.value);
								return {
									name: bold(
										truncate(nameById.get(p.project_id) ?? p.project_id, 28),
									),
									id: dim(p.project_id),
									cu: cu.toFixed(4),
									amt: fmtUsd(cu * plan.computeUsdPerCuHour),
									share: cyan(`${((p.value / totalSec) * 100).toFixed(1)}%`),
								};
							});
						note(renderTable(pCols, pRows));
					}

					if (!hasInvoiceData) {
						note("");
						note(
							dim(
								"to compare against your actual invoice, pass --expected <invoice.json> or --expected-total 38.38",
							),
						);
					}
				} catch (err) {
					spin.stop(`${red("✗")} failed`, 1);
					reportError("✗ invoice failed", err, g);
					process.exit(1);
				}
			},
		);
}

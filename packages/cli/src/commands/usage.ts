import type { Command } from "commander";
import {
	type ConsumptionMetric,
	type Granularity,
	getConsumptionHistoryPerProject,
	listOrganizations,
	listProjects,
	type ProjectConsumption,
} from "../lib/api.js";
import { parseRange } from "../lib/dates.js";
import {
	bar,
	fmtBytes,
	fmtComputeUnitHours,
	fmtNumber,
	truncate,
} from "../lib/format.js";
import {
	bold,
	dim,
	echoCommand,
	emit,
	emitNextSteps,
	green,
	neonGreen,
	note,
	red,
	reportError,
} from "../lib/output.js";
import { makeSpinner, type Spinner } from "../lib/spinner.js";
import { renderTable } from "../lib/table.js";

type Globals = { json?: boolean; quiet?: boolean; org?: string };

async function resolveOrgId(
	spin: Spinner,
	g: Globals,
): Promise<string | undefined> {
	// Personal API keys: enumerate orgs.
	try {
		const orgs = await listOrganizations();
		if (orgs.length === 1) {
			const only = orgs[0];
			if (only) {
				spin.message(
					`fetching consumption ${dim(`(org: ${only.handle ?? only.id})`)}`,
				);
				return only.id;
			}
		}
		if (orgs.length > 1) {
			spin.stop(`${red("✗")} multiple orgs`, 1);
			const list = orgs
				.map((o) => `  ${o.id}  ${o.name}${o.handle ? ` (${o.handle})` : ""}`)
				.join("\n");
			reportError(
				"✗ usage failed",
				`you belong to ${orgs.length} organizations — pick one with --org <id>:\n${list}`,
				g,
			);
			return undefined;
		}
		// orgs.length === 0: fall through to /projects probe (could be a personal account with no org)
	} catch {
		// Org API keys: /users/me/organizations is forbidden — fall through to /projects.
	}
	// Org API keys (and personal keys with no org): infer org_id from the first project.
	try {
		const projects = await listProjects();
		const orgIds = Array.from(
			new Set(
				projects.map((p) => p.org_id).filter((x): x is string => Boolean(x)),
			),
		);
		if (orgIds.length === 1) {
			const id = orgIds[0];
			if (id) {
				spin.message(`fetching consumption ${dim(`(org: ${id})`)}`);
				return id;
			}
		}
		if (orgIds.length > 1) {
			spin.stop(`${red("✗")} multiple orgs`, 1);
			reportError(
				"✗ usage failed",
				`projects span ${orgIds.length} orgs — pick one with --org <id>:\n${orgIds.map((id) => `  ${id}`).join("\n")}`,
				g,
			);
			return undefined;
		}
		spin.stop(`${red("✗")} no org found`, 1);
		reportError(
			"✗ usage failed",
			"could not resolve org_id automatically — pass --org <id>",
			g,
		);
		return undefined;
	} catch (err) {
		spin.stop(`${red("✗")} failed`, 1);
		reportError("✗ usage failed", err, g);
		return undefined;
	}
}

const DEFAULT_METRICS: ConsumptionMetric[] = [
	"compute_unit_seconds",
	"root_branch_bytes_month",
	"child_branch_bytes_month",
	"public_network_transfer_bytes",
];

function parseMetrics(raw?: string): ConsumptionMetric[] {
	if (!raw) return DEFAULT_METRICS;
	return raw.split(",").map((s) => s.trim()) as ConsumptionMetric[];
}

function aggregateProject(
	projectConsumption: ProjectConsumption,
	metric: ConsumptionMetric,
): number {
	let total = 0;
	for (const period of projectConsumption.periods) {
		for (const tf of period.consumption) {
			for (const m of tf.metrics) {
				if (m.metric_name === metric) total += m.value;
			}
		}
	}
	return total;
}

function aggregateProjectMax(
	projectConsumption: ProjectConsumption,
	metric: ConsumptionMetric,
): number {
	let max = 0;
	for (const period of projectConsumption.periods) {
		for (const tf of period.consumption) {
			for (const m of tf.metrics) {
				if (m.metric_name === metric) max = Math.max(max, m.value);
			}
		}
	}
	return max;
}

function timeframesByMetric(
	projectConsumption: ProjectConsumption,
	metric: ConsumptionMetric,
): { time_window_start: string; value: number }[] {
	const out: { time_window_start: string; value: number }[] = [];
	for (const period of projectConsumption.periods) {
		for (const tf of period.consumption) {
			for (const m of tf.metrics) {
				if (m.metric_name !== metric) continue;
				out.push({ time_window_start: tf.timeframe_start, value: m.value });
			}
		}
	}
	return out.sort((a, b) =>
		a.time_window_start.localeCompare(b.time_window_start),
	);
}

function formatMetric(metric: ConsumptionMetric, value: number): string {
	switch (metric) {
		case "compute_unit_seconds":
			return fmtComputeUnitHours(value);
		case "root_branch_bytes_month":
		case "child_branch_bytes_month":
		case "instant_restore_bytes_month":
		case "public_network_transfer_bytes":
		case "private_network_transfer_bytes":
			return fmtBytes(value);
		case "extra_branches_month":
			return fmtNumber(value);
	}
}

function metricHeader(metric: ConsumptionMetric): string {
	switch (metric) {
		case "compute_unit_seconds":
			return "COMPUTE";
		case "root_branch_bytes_month":
			return "ROOT BR";
		case "child_branch_bytes_month":
			return "CHILD BR";
		case "instant_restore_bytes_month":
			return "RESTORE";
		case "public_network_transfer_bytes":
			return "EGRESS";
		case "private_network_transfer_bytes":
			return "PRIV EGR";
		case "extra_branches_month":
			return "EXTRA BR";
	}
}

export function registerUsageCommands(program: Command): void {
	program
		.command("usage")
		.description(
			"consumption per project — the metric story Neon's dashboard hides",
		)
		.option("--from <iso>", "ISO start (default: start of current month UTC)")
		.option("--to <iso>", "ISO end (default: now)")
		.option("--last <duration>", "e.g. 24h, 7d, 4w, 3mo (overridden by --from)")
		.option(
			"--granularity <g>",
			"hourly (last 168h) | daily (last 60d) | monthly (last year)",
			"daily",
		)
		.option(
			"--metrics <list>",
			"comma-separated v2 metrics; default: compute_unit_seconds,root_branch_bytes_month,child_branch_bytes_month,public_network_transfer_bytes",
		)
		.option(
			"--project <id>",
			"show only this project (and render a per-bucket chart)",
		)
		.option("--org <id>", "scope to an organization")
		.option("--limit <n>", "render top N projects (sorted by compute)", "20")
		.action(
			async (opts: {
				from?: string;
				to?: string;
				last?: string;
				granularity?: string;
				metrics?: string;
				project?: string;
				org?: string;
				limit?: string;
			}) => {
				const g = program.opts() as Globals;
				echoCommand(g);
				const spin = makeSpinner(g);
				const granularity = (opts.granularity ?? "daily") as Granularity;
				const { from, to } = parseRange({ ...opts, granularity });
				const metrics = parseMetrics(opts.metrics);
				let orgId = opts.org ?? g.org;
				const limit = Math.max(1, Number.parseInt(opts.limit ?? "20", 10));
				spin.start(
					`fetching consumption ${dim(`${from.slice(0, 10)} → ${to.slice(0, 10)} · ${granularity}`)}`,
				);
				try {
					if (!orgId) {
						orgId = await resolveOrgId(spin, g);
						if (!orgId) {
							process.exit(1);
						}
					}
					const res = await getConsumptionHistoryPerProject({
						from,
						to,
						granularity,
						metrics,
						orgId,
						projectIds: opts.project ? [opts.project] : undefined,
					});
					const projects = res.projects ?? [];
					spin.stop(
						`${green("✓")} ${projects.length} project${projects.length === 1 ? "" : "s"} ${dim(`· ${granularity}`)}`,
					);
					if (g.json) {
						emit(
							{
								range: { from, to, granularity },
								metrics,
								projects: projects.map((p) => ({
									project_id: p.project_id,
									totals: Object.fromEntries(
										metrics.map((m) => [m, aggregateProject(p, m)]),
									),
									periods: p.periods,
								})),
							},
							g,
						);
						return;
					}
					if (projects.length === 0) {
						note(dim("no consumption in this window"));
						return;
					}

					// Resolve project names (best-effort; ignore failures)
					let nameById: Map<string, string> = new Map();
					try {
						const list = await listProjects(orgId);
						nameById = new Map(list.map((p) => [p.id, p.name]));
					} catch {
						// fall through with ids only
					}

					// Per-project totals table, sorted by primary metric
					const primary = metrics[0] ?? "compute_unit_seconds";
					const rows = projects
						.map((pc) => ({
							pc,
							totals: Object.fromEntries(
								metrics.map((m) => [m, aggregateProject(pc, m)]),
							) as Record<ConsumptionMetric, number>,
						}))
						.sort((a, b) => (b.totals[primary] ?? 0) - (a.totals[primary] ?? 0))
						.slice(0, limit);

					const totalsByMetric: Record<string, number> = {};
					for (const r of rows) {
						for (const m of metrics) {
							totalsByMetric[m] = (totalsByMetric[m] ?? 0) + (r.totals[m] ?? 0);
						}
					}

					note("");
					note(neonGreen(bold("usage by project")));
					note(
						dim(
							`window  ${from.slice(0, 16).replace("T", " ")}  →  ${to.slice(0, 16).replace("T", " ")} UTC  ·  ${granularity}`,
						),
					);
					note("");

					const columns = [
						{ key: "name", header: "PROJECT" },
						{ key: "id", header: "ID" },
						...metrics.map((m) => ({
							key: m,
							header: metricHeader(m),
							align: "right" as const,
						})),
					];
					const tableRows = rows.map((r) => {
						const name = nameById.get(r.pc.project_id) ?? r.pc.project_id;
						const row: Record<string, string> = {
							name: bold(truncate(name, 28)),
							id: dim(r.pc.project_id),
						};
						for (const m of metrics) row[m] = formatMetric(m, r.totals[m] ?? 0);
						return row;
					});
					// Totals footer
					const totalsRow: Record<string, string> = {
						name: dim("TOTAL"),
						id: "",
					};
					for (const m of metrics)
						totalsRow[m] = bold(formatMetric(m, totalsByMetric[m] ?? 0));
					tableRows.push(totalsRow);
					note(renderTable(columns, tableRows));

					// If a single project is selected, render a per-bucket chart for the primary metric
					if (opts.project && rows.length === 1) {
						const only = rows[0];
						if (!only) return;
						const series = timeframesByMetric(only.pc, primary);
						if (series.length === 0) {
							note("");
							note(
								dim(`no ${metricHeader(primary)} data points in this window`),
							);
						} else {
							const max = aggregateProjectMax(only.pc, primary);
							note("");
							note(
								neonGreen(
									bold(`${metricHeader(primary)} by ${granularity} bucket`),
								),
							);
							const labelW = granularity === "hourly" ? 16 : 10;
							for (const t of series) {
								const label = t.time_window_start
									.replace("T", " ")
									.slice(0, labelW)
									.padEnd(labelW, " ");
								const value = formatMetric(primary, t.value);
								note(`  ${dim(label)}  ${bar(t.value, max, 28)}  ${value}`);
							}
						}
					}

					emitNextSteps(
						[
							...(opts.project
								? []
								: [
										{
											command: "neon usage --project <id>",
											description:
												"drill into one project with a per-bucket chart",
										},
									]),
							{
								command: "neon usage --granularity hourly --last 24h",
								description: "zoom in on the last day",
							},
							{
								command: "neon billing",
								description: "current-period running totals",
							},
						],
						g,
					);
				} catch (err) {
					spin.stop(`${red("✗")} failed`, 1);
					reportError("✗ usage failed", err, g);
					process.exit(1);
				}
			},
		);
}

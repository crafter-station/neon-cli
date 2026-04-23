import type { Command } from "commander";
import { listProjects } from "../lib/api.js";
import { fmtBytes, fmtRelative, truncate } from "../lib/format.js";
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
import { makeSpinner } from "../lib/spinner.js";
import { renderTable } from "../lib/table.js";

type Globals = { json?: boolean; quiet?: boolean; org?: string };

type SortKey = "transfer" | "written" | "storage" | "name";

export function registerBillingCommands(program: Command): void {
	program
		.command("billing")
		.description("current billing-period running totals across all projects")
		.option("--org <id>", "scope to an organization")
		.option("--sort <key>", "transfer | written | storage | name", "transfer")
		.action(async (opts: { org?: string; sort?: SortKey }) => {
			const g = program.opts() as Globals;
			echoCommand(g);
			const spin = makeSpinner(g);
			spin.start("fetching projects");
			try {
				const orgId = opts.org ?? g.org;
				const projects = await listProjects(orgId);
				spin.stop(
					`${green("✓")} ${projects.length} project${projects.length === 1 ? "" : "s"}`,
				);
				if (g.json) {
					emit(
						{
							totals: {
								data_transfer_bytes: projects.reduce(
									(a, p) => a + (p.data_transfer_bytes ?? 0),
									0,
								),
								written_data_bytes: projects.reduce(
									(a, p) => a + (p.written_data_bytes ?? 0),
									0,
								),
								data_storage_bytes_hour: projects.reduce(
									(a, p) => a + (p.data_storage_bytes_hour ?? 0),
									0,
								),
							},
							projects,
						},
						g,
					);
					return;
				}
				if (projects.length === 0) {
					note(dim("no projects"));
					return;
				}
				const sortKey = (opts.sort ?? "transfer") as SortKey;
				const sorted = [...projects].sort((a, b) => {
					switch (sortKey) {
						case "name":
							return (a.name ?? "").localeCompare(b.name ?? "");
						case "written":
							return (b.written_data_bytes ?? 0) - (a.written_data_bytes ?? 0);
						case "storage":
							return (
								(b.data_storage_bytes_hour ?? 0) -
								(a.data_storage_bytes_hour ?? 0)
							);
						default:
							return (
								(b.data_transfer_bytes ?? 0) - (a.data_transfer_bytes ?? 0)
							);
					}
				});
				const totals = {
					transfer: sorted.reduce(
						(a, p) => a + (p.data_transfer_bytes ?? 0),
						0,
					),
					written: sorted.reduce((a, p) => a + (p.written_data_bytes ?? 0), 0),
					storage: sorted.reduce(
						(a, p) => a + (p.data_storage_bytes_hour ?? 0),
						0,
					),
				};
				note("");
				note(neonGreen(bold("billing period · running totals")));
				note(
					dim(
						`numbers below are returned by GET /projects — they reset at the start of each billing period`,
					),
				);
				note("");
				const tableRows = sorted.map((p) => ({
					name: bold(truncate(p.name, 28)),
					id: dim(p.id),
					region: p.region_id ?? dim("—"),
					transfer: fmtBytes(p.data_transfer_bytes ?? 0),
					written: fmtBytes(p.written_data_bytes ?? 0),
					storage: fmtBytes(p.data_storage_bytes_hour ?? 0),
					updated: dim(fmtRelative(p.updated_at)),
				}));
				tableRows.push({
					name: dim("TOTAL"),
					id: "",
					region: "",
					transfer: bold(fmtBytes(totals.transfer)),
					written: bold(fmtBytes(totals.written)),
					storage: bold(fmtBytes(totals.storage)),
					updated: "",
				});
				note(
					renderTable(
						[
							{ key: "name", header: "PROJECT" },
							{ key: "id", header: "ID" },
							{ key: "region", header: "REGION" },
							{ key: "transfer", header: "TRANSFER", align: "right" },
							{ key: "written", header: "WRITTEN", align: "right" },
							{ key: "storage", header: "STORAGE·H", align: "right" },
							{ key: "updated", header: "UPDATED", align: "right" },
						],
						tableRows,
					),
				);
				emitNextSteps(
					[
						{
							command: "neon usage --granularity daily",
							description: "see how this month's totals were earned",
						},
					],
					g,
				);
			} catch (err) {
				spin.stop(`${red("✗")} failed`, 1);
				reportError("✗ billing failed", err, g);
				process.exit(1);
			}
		});
}

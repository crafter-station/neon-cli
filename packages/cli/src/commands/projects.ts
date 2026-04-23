import type { Command } from "commander";
import { getProject, listProjects } from "../lib/api.js";
import { fmtBytes, fmtDate, fmtRelative, truncate } from "../lib/format.js";
import {
	bold,
	dim,
	echoCommand,
	emit,
	emitNextSteps,
	green,
	note,
	red,
	reportError,
} from "../lib/output.js";
import { makeSpinner } from "../lib/spinner.js";
import { renderTable } from "../lib/table.js";

type Globals = { json?: boolean; quiet?: boolean; org?: string };

export function registerProjectCommands(program: Command): void {
	program
		.command("projects")
		.alias("project")
		.description("list neon projects")
		.option("--org <id>", "filter by organization id")
		.action(async (opts: { org?: string }) => {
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
					emit(projects, g);
					return;
				}
				if (projects.length === 0) {
					note(dim("no projects found"));
					return;
				}
				const sorted = [...projects].sort((a, b) =>
					(b.updated_at ?? "").localeCompare(a.updated_at ?? ""),
				);
				const table = renderTable(
					[
						{ key: "name", header: "NAME" },
						{ key: "id", header: "ID" },
						{ key: "region", header: "REGION" },
						{ key: "pg", header: "PG", align: "right" },
						{
							key: "transfer",
							header: "TRANSFER (BILLING PERIOD)",
							align: "right",
						},
						{ key: "updated", header: "UPDATED", align: "right" },
					],
					sorted.map((pr) => ({
						name: bold(truncate(pr.name, 28)),
						id: dim(pr.id),
						region: pr.region_id ?? dim("—"),
						pg: pr.pg_version ? String(pr.pg_version) : dim("—"),
						transfer: fmtBytes(pr.data_transfer_bytes ?? 0),
						updated: dim(fmtRelative(pr.updated_at)),
					})),
				);
				note(table);
				emitNextSteps(
					[
						{
							command: "neon usage",
							description: "consumption per project (this month)",
						},
						{
							command: "neon project show <id>",
							description: "details for one project",
						},
					],
					g,
				);
			} catch (err) {
				spin.stop(`${red("✗")} failed`, 1);
				reportError("✗ projects failed", err, g);
				process.exit(1);
			}
		});

	program
		.command("project-show <id>")
		.description("show one project's details and current-period totals")
		.action(async (id: string) => {
			const g = program.opts() as Globals;
			echoCommand(g);
			const spin = makeSpinner(g);
			spin.start(`fetching ${id}`);
			try {
				const { project } = await getProject(id);
				spin.stop(`${green("✓")} ${bold(project.name)}`);
				if (g.json) {
					emit(project, g);
					return;
				}
				note("");
				note(`${dim("id          ")} ${project.id}`);
				note(`${dim("region      ")} ${project.region_id ?? dim("—")}`);
				note(`${dim("pg version  ")} ${project.pg_version ?? dim("—")}`);
				note(`${dim("created     ")} ${fmtDate(project.created_at)}`);
				note(`${dim("updated     ")} ${fmtRelative(project.updated_at)}`);
				note("");
				note(bold("current billing period"));
				note(
					`  ${dim("data transfer  ")} ${fmtBytes(project.data_transfer_bytes ?? 0)}`,
				);
				note(
					`  ${dim("written data   ")} ${fmtBytes(project.written_data_bytes ?? 0)}`,
				);
				note(
					`  ${dim("storage·hour   ")} ${fmtBytes(project.data_storage_bytes_hour ?? 0)}`,
				);
				if (project.compute_time_seconds !== undefined) {
					note(
						`  ${dim("compute time   ")} ${(project.compute_time_seconds / 3600).toFixed(2)} ${dim("CU·h")}`,
					);
				}
				emitNextSteps(
					[
						{
							command: `neon usage --project ${project.id}`,
							description: "time-series consumption for this project",
						},
					],
					g,
				);
			} catch (err) {
				spin.stop(`${red("✗")} failed`, 1);
				reportError("✗ project show failed", err, g);
				process.exit(1);
			}
		});
}

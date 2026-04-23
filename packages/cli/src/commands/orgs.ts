import type { Command } from "commander";
import { listOrganizations } from "../lib/api.js";
import { fmtRelative, truncate } from "../lib/format.js";
import {
	bold,
	dim,
	echoCommand,
	emit,
	green,
	note,
	red,
	reportError,
} from "../lib/output.js";
import { makeSpinner } from "../lib/spinner.js";
import { renderTable } from "../lib/table.js";

type Globals = { json?: boolean; quiet?: boolean };

export function registerOrgCommands(program: Command): void {
	program
		.command("orgs")
		.alias("org")
		.description("list neon organizations you belong to")
		.action(async () => {
			const g = program.opts() as Globals;
			echoCommand(g);
			const spin = makeSpinner(g);
			spin.start("fetching orgs");
			try {
				const orgs = await listOrganizations();
				spin.stop(
					`${green("✓")} ${orgs.length} organization${orgs.length === 1 ? "" : "s"}`,
				);
				if (g.json) {
					emit(orgs, g);
					return;
				}
				if (orgs.length === 0) {
					note(dim("no organizations found"));
					return;
				}
				const table = renderTable(
					[
						{ key: "name", header: "NAME" },
						{ key: "handle", header: "HANDLE" },
						{ key: "id", header: "ID" },
						{ key: "plan", header: "PLAN" },
						{ key: "created", header: "CREATED", align: "right" },
					],
					orgs.map((o) => ({
						name: bold(truncate(o.name, 28)),
						handle: o.handle ?? dim("—"),
						id: dim(o.id),
						plan: o.plan ?? dim("—"),
						created: dim(fmtRelative(o.created_at)),
					})),
				);
				note(table);
			} catch (err) {
				spin.stop(`${red("✗")} failed`, 1);
				reportError("✗ orgs failed", err, g);
				process.exit(1);
			}
		});
}

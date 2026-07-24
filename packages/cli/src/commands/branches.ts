import type { Command } from "commander";
import { type Branch, listBranches, listProjects } from "../lib/api.js";
import { fmtBytes, fmtRelative, truncate } from "../lib/format.js";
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
	yellow,
} from "../lib/output.js";
import { makeSpinner } from "../lib/spinner.js";
import { renderTable } from "../lib/table.js";

type Globals = { json?: boolean; quiet?: boolean; org?: string };

const CONCURRENCY = 8;

async function mapWithLimit<T, R>(
	items: T[],
	limit: number,
	fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
	const results: R[] = new Array(items.length);
	let next = 0;
	const workers = Array.from(
		{ length: Math.min(limit, items.length) },
		async () => {
			while (true) {
				const i = next++;
				if (i >= items.length) return;
				const item = items[i];
				if (item === undefined) return;
				results[i] = await fn(item, i);
			}
		},
	);
	await Promise.all(workers);
	return results;
}

type BranchWithProject = Branch & { project_name?: string };

export function registerBranchCommands(program: Command): void {
	program
		.command("branches")
		.alias("branch")
		.description("list branches across one or all projects")
		.option(
			"--project <id>",
			"limit to a single project id (otherwise fans out across the org)",
		)
		.option("--org <id>", "filter projects by organization id")
		.option("--non-default-only", "hide root/default branches")
		.action(
			async (opts: {
				project?: string;
				org?: string;
				nonDefaultOnly?: boolean;
			}) => {
				const g = program.opts() as Globals;
				echoCommand(g);
				const spin = makeSpinner(g);
				try {
					let rows: BranchWithProject[] = [];
					if (opts.project) {
						spin.start(`fetching branches for ${opts.project}`);
						const branches = await listBranches(opts.project);
						rows = branches;
						spin.stop(
							`${green("✓")} ${branches.length} branch${branches.length === 1 ? "" : "es"}`,
						);
					} else {
						spin.start("listing projects");
						const orgId = opts.org ?? g.org;
						const projects = await listProjects(orgId);
						spin.message(
							`fetching branches across ${projects.length} project${projects.length === 1 ? "" : "s"}`,
						);
						const perProject = await mapWithLimit(
							projects,
							CONCURRENCY,
							async (p) => {
								try {
									const branches = await listBranches(p.id);
									return branches.map((b) => ({ ...b, project_name: p.name }));
								} catch {
									return [] as BranchWithProject[];
								}
							},
						);
						rows = perProject.flat();
						spin.stop(
							`${green("✓")} ${rows.length} branch${rows.length === 1 ? "" : "es"} across ${projects.length} project${projects.length === 1 ? "" : "s"}`,
						);
					}

					const filtered = opts.nonDefaultOnly
						? rows.filter((b) => !(b.default ?? b.primary) && !!b.parent_id)
						: rows;

					if (g.json) {
						emit(filtered, g);
						return;
					}
					if (filtered.length === 0) {
						note(dim("no branches found"));
						return;
					}

					const sorted = [...filtered].sort((a, b) => {
						const proj = (a.project_name ?? "").localeCompare(
							b.project_name ?? "",
						);
						if (proj !== 0) return proj;
						const ad = (a.default ?? a.primary) ? 0 : 1;
						const bd = (b.default ?? b.primary) ? 0 : 1;
						if (ad !== bd) return ad - bd;
						return (b.updated_at ?? "").localeCompare(a.updated_at ?? "");
					});

					const showProject = !opts.project;
					const columns = [
						...(showProject
							? [{ key: "project", header: "PROJECT" } as const]
							: []),
						{ key: "name", header: "BRANCH" } as const,
						{ key: "id", header: "ID" } as const,
						{ key: "kind", header: "KIND" } as const,
						{ key: "size", header: "LOGICAL SIZE", align: "right" } as const,
						{ key: "updated", header: "UPDATED", align: "right" } as const,
					];

					const table = renderTable(
						columns,
						sorted.map((b) => {
							const isDefault = b.default ?? b.primary ?? false;
							const isRoot = !b.parent_id;
							const kind = isDefault
								? green("default")
								: isRoot
									? dim("root")
									: b.protected
										? yellow("protected")
										: dim("child");
							return {
								project: dim(truncate(b.project_name ?? "—", 24)),
								name: bold(truncate(b.name, 28)),
								id: dim(b.id),
								kind,
								size: fmtBytes(b.logical_size ?? 0),
								updated: dim(fmtRelative(b.updated_at)),
							};
						}),
					);
					note(table);

					if (!opts.project) {
						const total = filtered.length;
						const perProjCounts = new Map<string, number>();
						for (const b of filtered) {
							const k = b.project_name ?? b.project_id;
							perProjCounts.set(k, (perProjCounts.get(k) ?? 0) + 1);
						}
						const top = [...perProjCounts.entries()]
							.sort((a, b) => b[1] - a[1])
							.slice(0, 5);
						note("");
						note(`${dim("total branches")}  ${bold(String(total))}`);
						if (top.length > 0) {
							note(dim("top projects by branch count"));
							for (const [name, count] of top) {
								note(
									`  ${dim("·")} ${truncate(name, 32)}  ${bold(String(count))}`,
								);
							}
						}
					}

					emitNextSteps(
						[
							{
								command: "neon branches --non-default-only",
								description:
									"hide root/default branches to spot the billable ones",
							},
							{
								command: "neon branches --project <id> --json",
								description: "raw branch payload for one project",
							},
						],
						g,
					);
				} catch (err) {
					spin.stop(`${red("✗")} failed`, 1);
					reportError("✗ branches failed", err, g);
					process.exit(1);
				}
			},
		);
}

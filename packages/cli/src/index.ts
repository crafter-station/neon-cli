import { Command } from "commander";
import { registerAuthCommands } from "./commands/auth.js";
import { registerBillingCommands } from "./commands/billing.js";
import { registerBranchCommands } from "./commands/branches.js";
import { registerInvoiceCommands } from "./commands/invoice.js";
import { registerOrgCommands } from "./commands/orgs.js";
import { registerProjectCommands } from "./commands/projects.js";
import { registerUsageCommands } from "./commands/usage.js";
import { printBanner } from "./lib/banner.js";

const VERSION = "0.0.3";

const program = new Command();

program
	.name("neon")
	.description(
		"agent-friendly CLI for Neon — usage, projects, billing without opening the dashboard",
	)
	.version(VERSION)
	.option("--json", "emit JSON to stdout (auto-on when piped)")
	.option("-q, --quiet", "suppress spinners and progress chatter")
	.option("--org <id>", "default organization id (overridden per-command)");

registerAuthCommands(program);
registerProjectCommands(program);
registerBranchCommands(program);
registerOrgCommands(program);
registerUsageCommands(program);
registerBillingCommands(program);
registerInvoiceCommands(program);

const argv = process.argv.slice(2);
const isHelp =
	argv.length === 0 ||
	argv[0] === "--help" ||
	argv[0] === "-h" ||
	argv[0] === "help";
const isJsonMode = argv.includes("--json") || !process.stdout.isTTY;
if (isHelp && !isJsonMode) {
	printBanner(VERSION);
}

program.parseAsync(process.argv).catch((err) => {
	const msg = err instanceof Error ? err.message : String(err);
	process.stderr.write(`${msg}\n`);
	process.exit(1);
});

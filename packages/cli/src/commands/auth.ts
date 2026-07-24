import * as p from "@clack/prompts";
import type { Command } from "commander";
import { whoami } from "../lib/api.js";
import {
	clearConfig,
	configPath,
	getApiKey,
	loadConfig,
	saveConfig,
} from "../lib/config.js";
import {
	bold,
	dim,
	echoCommand,
	emit,
	green,
	neonGreen,
	note,
	red,
	reportError,
} from "../lib/output.js";
import { makeSpinner } from "../lib/spinner.js";

type Globals = { json?: boolean; quiet?: boolean };

function isInteractive(g: Globals): boolean {
	return Boolean(process.stdout.isTTY) && !g.json;
}

function abortIfCancelled<T>(value: T | symbol): T {
	if (p.isCancel(value)) {
		p.cancel("aborted");
		process.exit(130);
	}
	return value as T;
}

export function registerAuthCommands(program: Command): void {
	const auth = program.command("auth").description("authenticate with Neon");

	auth
		.command("login")
		.description(
			"save your Neon API key (https://console.neon.tech/app/settings/api-keys)",
		)
		.option("--api-key <key>", "set non-interactively")
		.action(async (opts: { apiKey?: string }) => {
			const g = program.opts() as Globals;
			echoCommand(g);
			let apiKey = opts.apiKey ?? process.env.NEON_API_KEY;
			if (!apiKey && isInteractive(g)) {
				p.intro(neonGreen("neon auth login"));
				note(
					dim(
						"create a key at https://console.neon.tech/app/settings/api-keys",
					),
				);
				apiKey = abortIfCancelled(
					await p.password({
						message: "api key",
						mask: "•",
						validate: (v) =>
							(v ?? "").trim().length >= 20 ? undefined : "too short",
					}),
				);
			}
			if (!apiKey) {
				reportError("✗ login failed", "no api key provided", g);
				process.exit(1);
			}
			const spin = makeSpinner(g);
			spin.start("verifying key");
			try {
				const me = await whoami().catch(async () => {
					const cfg = await loadConfig();
					await saveConfig({ ...cfg, apiKey });
					return whoami();
				});
				const cfg = await loadConfig();
				await saveConfig({ ...cfg, apiKey });
				spin.stop(
					`${green("✓")} authenticated as ${bold(me.email ?? me.login ?? me.id)}`,
				);
				if (g.json) emit({ ok: true, user: me }, g);
				if (isInteractive(g)) p.outro(`stored at ${dim(configPath())}`);
			} catch (err) {
				spin.stop(`${red("✗")} key rejected`, 1);
				reportError("✗ login failed", err, g);
				process.exit(1);
			}
		});

	auth
		.command("logout")
		.description("forget the saved API key")
		.action(async () => {
			const g = program.opts() as Globals;
			echoCommand(g);
			await clearConfig();
			emit({ ok: true }, g, () =>
				note(`${green("✓")} forgot api key (${dim(configPath())})`),
			);
		});

	auth
		.command("status")
		.description("show whether an api key is configured")
		.action(async () => {
			const g = program.opts() as Globals;
			echoCommand(g);
			const fromEnv = Boolean(process.env.NEON_API_KEY);
			const key = await getApiKey();
			const status = {
				authenticated: Boolean(key),
				source: fromEnv ? "env (NEON_API_KEY)" : key ? "config" : "none",
				configPath: configPath(),
			};
			emit(status, g, () => {
				if (!status.authenticated) {
					note(
						`${red("✗")} not authenticated — run ${bold("neon auth login")}`,
					);
					return;
				}
				note(
					`${green("✓")} authenticated ${dim(`(source: ${status.source})`)}`,
				);
			});
		});

	auth
		.command("whoami")
		.description("show the user that the current api key belongs to")
		.action(async () => {
			const g = program.opts() as Globals;
			echoCommand(g);
			const spin = makeSpinner(g);
			spin.start("fetching user");
			try {
				const me = await whoami();
				spin.stop(`${green("✓")} ${bold(me.email ?? me.login ?? me.id)}`);
				emit(me, g, () => {
					note(`${dim("id   ")} ${me.id}`);
					if (me.email) note(`${dim("email")} ${me.email}`);
					if (me.name) note(`${dim("name ")} ${me.name}`);
					if (me.plan) note(`${dim("plan ")} ${me.plan}`);
				});
			} catch (err) {
				spin.stop(`${red("✗")} failed`, 1);
				reportError("✗ whoami failed", err, g);
				process.exit(1);
			}
		});
}

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type Config = {
	apiKey?: string;
	defaultOrgId?: string;
	defaultProjectId?: string;
	updatedAt: string;
};

function home(): string {
	return process.env.NEON_HOME ?? join(homedir(), ".neon");
}

function configFile(): string {
	return join(home(), "config.json");
}

export async function loadConfig(): Promise<Config> {
	try {
		const raw = await readFile(configFile(), "utf8");
		return JSON.parse(raw) as Config;
	} catch {
		return { updatedAt: new Date().toISOString() };
	}
}

export async function saveConfig(cfg: Config): Promise<void> {
	const next: Config = { ...cfg, updatedAt: new Date().toISOString() };
	const path = configFile();
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, JSON.stringify(next, null, 2), { mode: 0o600 });
}

export async function clearConfig(): Promise<void> {
	await saveConfig({ updatedAt: new Date().toISOString() });
}

export async function getApiKey(): Promise<string | undefined> {
	if (process.env.NEON_API_KEY) return process.env.NEON_API_KEY;
	const cfg = await loadConfig();
	return cfg.apiKey;
}

export function configPath(): string {
	return configFile();
}

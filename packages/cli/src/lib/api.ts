import { setTimeout as delay } from "node:timers/promises";
import { getApiKey } from "./config.js";

const BASE_URL = "https://console.neon.tech/api/v2";

export class NeonApiError extends Error {
	status: number;
	body: unknown;
	constructor(status: number, message: string, body: unknown) {
		super(message);
		this.name = "NeonApiError";
		this.status = status;
		this.body = body;
	}
}

export type RetryMethod = "GET" | "POST" | "PATCH" | "DELETE" | "PUT" | "HEAD";

export type RequestOptions = {
	method?: RetryMethod;
	query?: Record<string, string | number | boolean | undefined | null>;
	body?: unknown;
	apiKey?: string;
	/** Retries after the first attempt. Integer 0..MAX_RETRIES, default 3 (4 attempts). */
	retries?: number;
	/** Test seam: defaults to node:timers/promises setTimeout. */
	sleep?: (ms: number) => Promise<void>;
};

const RETRY_BASE_MS = 200;
const RETRY_CAP_MS = 2000;
const DEFAULT_RETRIES = 3;
export const MAX_RETRIES = 10;
const IDEMPOTENT_METHODS: RetryMethod[] = ["GET", "HEAD"];

function isRetryableStatus(status: number): boolean {
	return status === 429 || status >= 500;
}

function isRetryableMethod(method: RetryMethod): boolean {
	return IDEMPOTENT_METHODS.includes(method);
}

function resolveRetries(retries: number): number {
	if (!Number.isInteger(retries) || retries < 0 || retries > MAX_RETRIES) {
		throw new RangeError(
			`retries must be an integer between 0 and ${MAX_RETRIES}, got ${retries}`,
		);
	}
	return retries;
}

const IMF_FIXDATE_RE =
	/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/;
const RFC850_DATE_RE =
	/^[A-Z][a-z]+, \d{2}-[A-Z][a-z]{2}-\d{2} \d{2}:\d{2}:\d{2} GMT$/;
const ASCTIME_DATE_RE =
	/^[A-Z][a-z]{2} [A-Z][a-z]{2} [ \d]\d \d{2}:\d{2}:\d{2} \d{4}$/;

function isHttpDate(value: string): boolean {
	return (
		IMF_FIXDATE_RE.test(value) ||
		RFC850_DATE_RE.test(value) ||
		ASCTIME_DATE_RE.test(value)
	);
}

function parseHttpDateMs(value: string): number | undefined {
	const asGmt = ASCTIME_DATE_RE.test(value) ? `${value} GMT` : value;
	const at = Date.parse(asGmt);
	return Number.isNaN(at) ? undefined : at;
}

export function parseRetryAfterMs(header: string | null): number | undefined {
	if (header === null) return undefined;
	const value = header.trim();
	if (/^\d+$/.test(value)) return Number(value) * 1000;
	if (!isHttpDate(value)) return undefined;
	const at = parseHttpDateMs(value);
	if (at === undefined) return undefined;
	return Math.max(0, at - Date.now());
}

function retryDelayMs(
	attempt: number,
	retryAfterHeader: string | null,
): number | undefined {
	const fromHeader = parseRetryAfterMs(retryAfterHeader);
	if (fromHeader !== undefined) {
		return fromHeader > RETRY_CAP_MS ? undefined : fromHeader;
	}
	const jitter = Math.random() * RETRY_BASE_MS;
	return Math.min(RETRY_BASE_MS * 2 ** attempt + jitter, RETRY_CAP_MS);
}

function errorMessageFromBody(parsed: unknown, status: number): string {
	return (
		(parsed && typeof parsed === "object" && "message" in parsed
			? String((parsed as { message: unknown }).message)
			: undefined) ?? `neon api ${status}`
	);
}

function buildUrl(path: string, query?: RequestOptions["query"]): string {
	const url = new URL(
		path.startsWith("/") ? `${BASE_URL}${path}` : `${BASE_URL}/${path}`,
	);
	if (query) {
		for (const [k, v] of Object.entries(query)) {
			if (v === undefined || v === null) continue;
			url.searchParams.append(k, String(v));
		}
	}
	return url.toString();
}

export async function neonFetch<T = unknown>(
	path: string,
	opts: RequestOptions = {},
): Promise<T> {
	const apiKey = opts.apiKey ?? (await getApiKey());
	if (!apiKey) {
		throw new NeonApiError(
			401,
			"no api key — run `neon auth login` or set NEON_API_KEY",
			null,
		);
	}
	const method = opts.method ?? "GET";
	const maxRetries = resolveRetries(opts.retries ?? DEFAULT_RETRIES);
	const retryable = isRetryableMethod(method);
	const sleep = opts.sleep ?? ((ms: number) => delay(ms));
	const url = buildUrl(path, opts.query);
	const body = opts.body ? JSON.stringify(opts.body) : undefined;
	const headers = {
		accept: "application/json",
		authorization: `Bearer ${apiKey}`,
		...(opts.body ? { "content-type": "application/json" } : {}),
	};

	for (let attempt = 0; ; attempt++) {
		const res = await fetch(url, { method, headers, body });
		const text = await res.text();
		let parsed: unknown = null;
		if (text) {
			try {
				parsed = JSON.parse(text);
			} catch {
				parsed = text;
			}
		}
		if (res.ok) {
			return parsed as T;
		}
		const error = new NeonApiError(
			res.status,
			errorMessageFromBody(parsed, res.status),
			parsed,
		);
		if (!retryable || !isRetryableStatus(res.status) || attempt >= maxRetries) {
			throw error;
		}
		const delayMs = retryDelayMs(attempt, res.headers.get("Retry-After"));
		if (delayMs === undefined) {
			throw error;
		}
		await sleep(delayMs);
	}
}

export type Organization = {
	id: string;
	name: string;
	handle: string;
	plan?: string;
	created_at?: string;
};

export type Project = {
	id: string;
	name: string;
	platform_id?: string;
	region_id?: string;
	pg_version?: number;
	created_at?: string;
	updated_at?: string;
	org_id?: string | null;
	owner_id?: string;
	data_storage_bytes_hour?: number;
	data_transfer_bytes?: number;
	written_data_bytes?: number;
	compute_time_seconds?: number;
	active_time_seconds?: number;
	cpu_used_sec?: number;
	branch_logical_size_limit_bytes?: number;
	store_passwords?: boolean;
	default_endpoint_settings?: {
		autoscaling_limit_min_cu?: number;
		autoscaling_limit_max_cu?: number;
	};
};

// v2 (billing-aligned) consumption metrics — these match what gets invoiced.
export type ConsumptionMetric =
	| "compute_unit_seconds"
	| "root_branch_bytes_month"
	| "child_branch_bytes_month"
	| "instant_restore_bytes_month"
	| "public_network_transfer_bytes"
	| "private_network_transfer_bytes"
	| "extra_branches_month";

export type Granularity = "hourly" | "daily" | "monthly";

export type ConsumptionTimeframe = {
	timeframe_start: string;
	timeframe_end: string;
	metrics: { metric_name: ConsumptionMetric; value: number }[];
};

export type ProjectPeriod = {
	period_id?: string;
	period_plan?: string;
	period_start?: string;
	period_end?: string | null;
	consumption: ConsumptionTimeframe[];
};

export type ProjectConsumption = {
	project_id: string;
	periods: ProjectPeriod[];
};

export type ConsumptionResponse = {
	periods?: ProjectConsumption[];
	projects?: ProjectConsumption[];
};

export async function listProjects(orgId?: string): Promise<Project[]> {
	const all: Project[] = [];
	let cursor: string | undefined;
	while (true) {
		const res = await neonFetch<{
			projects: Project[];
			pagination?: { cursor?: string };
		}>("/projects", { query: { limit: 100, cursor, org_id: orgId } });
		const page = res.projects ?? [];
		all.push(...page);
		const next = res.pagination?.cursor;
		// Neon returns the same cursor even when the next page is empty — stop on no rows or no advance.
		if (page.length === 0 || !next || next === cursor) break;
		cursor = next;
	}
	return all;
}

export async function getProject(id: string): Promise<{ project: Project }> {
	return neonFetch(`/projects/${id}`);
}

export type Branch = {
	id: string;
	project_id: string;
	parent_id?: string;
	parent_lsn?: string;
	parent_timestamp?: string;
	name: string;
	current_state?: string;
	pending_state?: string;
	logical_size?: number;
	creation_source?: string;
	primary?: boolean;
	default?: boolean;
	protected?: boolean;
	cpu_used_sec?: number;
	compute_time_seconds?: number;
	active_time_seconds?: number;
	written_data_bytes?: number;
	data_transfer_bytes?: number;
	created_at?: string;
	updated_at?: string;
	last_reset_at?: string;
};

export async function listBranches(projectId: string): Promise<Branch[]> {
	const all: Branch[] = [];
	let cursor: string | undefined;
	while (true) {
		const res = await neonFetch<{
			branches: Branch[];
			pagination?: { cursor?: string };
		}>(`/projects/${projectId}/branches`, {
			query: { limit: 100, cursor },
		});
		const page = res.branches ?? [];
		all.push(...page);
		const next = res.pagination?.cursor;
		if (page.length === 0 || !next || next === cursor) break;
		cursor = next;
	}
	return all;
}

export async function listOrganizations(): Promise<Organization[]> {
	const res = await neonFetch<{ organizations?: Organization[] }>(
		"/users/me/organizations",
	);
	return res.organizations ?? [];
}

export type WhoAmI = {
	id: string;
	email?: string;
	name?: string;
	login?: string;
	last_name?: string;
	image?: string;
	plan?: string;
	billing_account?: {
		quota_reset_at_last?: string;
		subscription_type?: string;
	};
};

export async function whoami(): Promise<WhoAmI> {
	return neonFetch("/users/me");
}

export type ConsumptionQuery = {
	from: string;
	to: string;
	granularity: Granularity;
	metrics?: ConsumptionMetric[];
	orgId?: string;
	projectIds?: string[];
};

export async function getConsumptionHistoryPerProject(
	q: ConsumptionQuery,
): Promise<ConsumptionResponse> {
	const all: ProjectConsumption[] = [];
	let cursor: string | undefined;
	const metrics =
		q.metrics?.join(",") ??
		"compute_unit_seconds,root_branch_bytes_month,child_branch_bytes_month,public_network_transfer_bytes";
	while (true) {
		const res = await neonFetch<
			ConsumptionResponse & { pagination?: { cursor?: string } }
		>("/consumption_history/v2/projects", {
			query: {
				from: q.from,
				to: q.to,
				granularity: q.granularity,
				metrics,
				org_id: q.orgId,
				project_ids: q.projectIds?.join(","),
				limit: 100,
				cursor,
			},
		});
		const items = res.projects ?? res.periods ?? [];
		all.push(...items);
		const next = res.pagination?.cursor;
		if (items.length === 0 || !next || next === cursor) break;
		cursor = next;
	}
	return { projects: all };
}

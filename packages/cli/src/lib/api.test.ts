import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	mock,
	setSystemTime,
	test,
} from "bun:test";
import {
	MAX_RETRIES,
	NeonApiError,
	neonFetch,
	parseRetryAfterMs,
	type RequestOptions,
} from "./api.js";

const originalFetch = globalThis.fetch;
const originalApiKey = process.env.NEON_API_KEY;

function restoreGlobals(): void {
	globalThis.fetch = originalFetch;
	if (originalApiKey === undefined) {
		delete process.env.NEON_API_KEY;
	} else {
		process.env.NEON_API_KEY = originalApiKey;
	}
}

function jsonResponse(
	status: number,
	body: unknown,
	headers?: Record<string, string>,
): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json", ...headers },
	});
}

describe("neonFetch retry/backoff", () => {
	let fetchMock: ReturnType<typeof mock>;
	let sleeps: number[];

	beforeEach(() => {
		process.env.NEON_API_KEY = "test-key";
		sleeps = [];
		fetchMock = mock(() => Promise.resolve(jsonResponse(200, {})));
		globalThis.fetch = fetchMock as unknown as typeof fetch;
	});

	afterEach(() => {
		setSystemTime();
		restoreGlobals();
	});

	afterAll(() => {
		restoreGlobals();
	});

	const fakeSleep = (ms: number) => {
		sleeps.push(ms);
		return Promise.resolve();
	};

	const request = (path: string, opts: RequestOptions = {}) =>
		neonFetch(path, { sleep: fakeSleep, ...opts });

	test("429 then 200 → resolves; fetch called twice", async () => {
		const okBody = { projects: [] };
		fetchMock
			.mockResolvedValueOnce(jsonResponse(429, { message: "rate limited" }))
			.mockResolvedValueOnce(jsonResponse(200, okBody));

		const result = await request("/projects");

		expect(result).toEqual(okBody);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(sleeps).toHaveLength(1);
	});

	test("503 then 200 → resolves; fetch called twice", async () => {
		const okBody = { projects: [{ id: "p1" }] };
		fetchMock
			.mockResolvedValueOnce(jsonResponse(503, { message: "unavailable" }))
			.mockResolvedValueOnce(jsonResponse(200, okBody));

		const result = await request("/projects");

		expect(result).toEqual(okBody);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	test("500 then 200 → resolves; fetch called twice", async () => {
		const okBody = { projects: [] };
		fetchMock
			.mockResolvedValueOnce(jsonResponse(500, { message: "internal" }))
			.mockResolvedValueOnce(jsonResponse(200, okBody));

		const result = await request("/projects");

		expect(result).toEqual(okBody);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	test("persistent 429 → NeonApiError after 4 attempts with API message", async () => {
		fetchMock.mockImplementation(() =>
			Promise.resolve(jsonResponse(429, { message: "too many requests" })),
		);

		const caught = await request("/projects").catch((e: unknown) => e);

		expect(caught).toBeInstanceOf(NeonApiError);
		const err = caught as NeonApiError;
		expect(err.status).toBe(429);
		expect(err.message).toBe("too many requests");
		expect(err.body).toEqual({ message: "too many requests" });
		expect(fetchMock).toHaveBeenCalledTimes(4);
		expect(sleeps).toHaveLength(3);
	});

	test("non-retryable 400 → throws immediately; fetch once", async () => {
		fetchMock.mockImplementation(() =>
			Promise.resolve(jsonResponse(400, { message: "bad request" })),
		);

		const caught = await request("/projects").catch((e: unknown) => e);

		expect(caught).toBeInstanceOf(NeonApiError);
		const err = caught as NeonApiError;
		expect(err.status).toBe(400);
		expect(err.message).toBe("bad request");
		expect(err.body).toEqual({ message: "bad request" });
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	test("retries: 1 → persistent 429 calls fetch twice", async () => {
		fetchMock.mockImplementation(() =>
			Promise.resolve(jsonResponse(429, { message: "rate limited" })),
		);

		await expect(request("/projects", { retries: 1 })).rejects.toBeInstanceOf(
			NeonApiError,
		);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	test("retries: 0 → no retry at all", async () => {
		fetchMock.mockImplementation(() =>
			Promise.resolve(jsonResponse(429, { message: "rate limited" })),
		);

		await expect(request("/projects", { retries: 0 })).rejects.toBeInstanceOf(
			NeonApiError,
		);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(sleeps).toHaveLength(0);
	});

	test("invalid retry counts are rejected before any request", async () => {
		for (const retries of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
			const caught = await request("/projects", { retries }).catch(
				(e: unknown) => e,
			);
			expect(caught).toBeInstanceOf(RangeError);
			expect((caught as Error).message).toContain("retries must be");
		}

		expect(fetchMock).not.toHaveBeenCalled();
		expect(sleeps).toHaveLength(0);
	});

	test("retry counts above the documented bound are rejected", async () => {
		const caught = await request("/projects", {
			retries: MAX_RETRIES + 1,
		}).catch((e: unknown) => e);

		expect(caught).toBeInstanceOf(RangeError);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	test("non-idempotent methods are never retried", async () => {
		for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
			fetchMock.mockClear();
			sleeps = [];
			fetchMock.mockImplementation(() =>
				Promise.resolve(jsonResponse(503, { message: "unavailable" })),
			);

			const caught = await request("/projects", { method, body: {} }).catch(
				(e: unknown) => e,
			);

			expect(caught).toBeInstanceOf(NeonApiError);
			expect((caught as NeonApiError).status).toBe(503);
			expect(fetchMock).toHaveBeenCalledTimes(1);
			expect(sleeps).toHaveLength(0);
		}
	});

	test("POST with 503 is not retried even with retries available", async () => {
		fetchMock.mockImplementation(() =>
			Promise.resolve(jsonResponse(503, { message: "unavailable" })),
		);

		const caught = await request("/projects", {
			method: "POST",
			body: { name: "p" },
			retries: 3,
		}).catch((e: unknown) => e);

		expect(caught).toBeInstanceOf(NeonApiError);
		expect((caught as NeonApiError).status).toBe(503);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	test("HEAD is retried like GET", async () => {
		fetchMock
			.mockResolvedValueOnce(jsonResponse(503, { message: "unavailable" }))
			.mockResolvedValueOnce(jsonResponse(200, {}));

		await request("/projects", { method: "HEAD" });

		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	test("Retry-After: 0 honored → no wait; fetch twice", async () => {
		const okBody = { ok: true };
		fetchMock
			.mockResolvedValueOnce(
				jsonResponse(429, { message: "rate limited" }, { "Retry-After": "0" }),
			)
			.mockResolvedValueOnce(jsonResponse(200, okBody));

		const result = await request("/projects");

		expect(result).toEqual(okBody);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(sleeps).toEqual([0]);
	});

	test("Retry-After delta seconds honored verbatim", async () => {
		fetchMock
			.mockResolvedValueOnce(
				jsonResponse(429, { message: "rate limited" }, { "Retry-After": "1" }),
			)
			.mockResolvedValueOnce(jsonResponse(200, {}));

		await request("/projects");

		expect(sleeps).toEqual([1000]);
	});

	test("Retry-After: 1.5 is malformed → falls back to exponential backoff", async () => {
		fetchMock
			.mockResolvedValueOnce(
				jsonResponse(
					429,
					{ message: "rate limited" },
					{ "Retry-After": "1.5" },
				),
			)
			.mockResolvedValueOnce(jsonResponse(200, {}));

		await request("/projects");

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(sleeps).toHaveLength(1);
		expect(sleeps[0]).toBeGreaterThanOrEqual(200);
		expect(sleeps[0]).toBeLessThan(400);
	});

	test("malformed Retry-After falls back to exponential backoff", async () => {
		fetchMock
			.mockResolvedValueOnce(
				jsonResponse(
					429,
					{ message: "rate limited" },
					{ "Retry-After": "soon" },
				),
			)
			.mockResolvedValueOnce(jsonResponse(200, {}));

		await request("/projects");

		expect(sleeps).toHaveLength(1);
		expect(sleeps[0]).toBeGreaterThanOrEqual(200);
		expect(sleeps[0]).toBeLessThan(400);
	});

	test("Retry-After HTTP-date honored relative to now", async () => {
		setSystemTime(new Date("2026-04-30T06:00:00.000Z"));
		fetchMock
			.mockResolvedValueOnce(
				jsonResponse(
					429,
					{ message: "rate limited" },
					{ "Retry-After": "Wed, 30 Apr 2026 06:00:01 GMT" },
				),
			)
			.mockResolvedValueOnce(jsonResponse(200, {}));

		await request("/projects");

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(sleeps).toEqual([1000]);
	});

	test("Retry-After beyond the wait budget stops retrying", async () => {
		fetchMock.mockImplementation(() =>
			Promise.resolve(
				jsonResponse(429, { message: "slow down" }, { "Retry-After": "120" }),
			),
		);

		const caught = await request("/projects").catch((e: unknown) => e);

		expect(caught).toBeInstanceOf(NeonApiError);
		expect((caught as NeonApiError).status).toBe(429);
		expect((caught as NeonApiError).message).toBe("slow down");
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(sleeps).toHaveLength(0);
	});

	test("in-budget Retry-After repeats until retries are exhausted", async () => {
		fetchMock.mockImplementation(() =>
			Promise.resolve(
				jsonResponse(429, { message: "rate limited" }, { "Retry-After": "2" }),
			),
		);

		const caught = await request("/projects").catch((e: unknown) => e);

		expect(caught).toBeInstanceOf(NeonApiError);
		expect((caught as NeonApiError).status).toBe(429);
		expect(fetchMock).toHaveBeenCalledTimes(4);
		expect(sleeps).toEqual([2000, 2000, 2000]);
	});
});

describe("parseRetryAfterMs", () => {
	afterEach(() => {
		setSystemTime();
	});

	test("delta seconds → milliseconds", () => {
		expect(parseRetryAfterMs("3")).toBe(3000);
		expect(parseRetryAfterMs("0")).toBe(0);
		expect(parseRetryAfterMs(" 5 ")).toBe(5000);
	});

	test("malformed or absent → undefined", () => {
		expect(parseRetryAfterMs(null)).toBeUndefined();
		expect(parseRetryAfterMs("")).toBeUndefined();
		expect(parseRetryAfterMs("soon")).toBeUndefined();
		expect(parseRetryAfterMs("-5")).toBeUndefined();
		expect(parseRetryAfterMs("1.5")).toBeUndefined();
		expect(parseRetryAfterMs("2026-04-30T06:00:05.000Z")).toBeUndefined();
	});

	test("all three HTTP-date formats parse as GMT", () => {
		setSystemTime(new Date("2026-04-30T06:00:00.000Z"));
		expect(parseRetryAfterMs("Wed, 30 Apr 2026 06:00:03 GMT")).toBe(3000);
		expect(parseRetryAfterMs("Thursday, 30-Apr-26 06:00:03 GMT")).toBe(3000);
		expect(parseRetryAfterMs("Thu Apr 30 06:00:02 2026")).toBe(2000);
	});

	test("asctime with padded day parses as GMT, not local time", () => {
		setSystemTime(new Date("1994-11-06T08:49:30.000Z"));
		expect(parseRetryAfterMs("Sun Nov  6 08:49:37 1994")).toBe(7000);
	});

	test("HTTP-date in the future → delay from now", () => {
		setSystemTime(new Date("2026-04-30T06:00:00.000Z"));
		expect(parseRetryAfterMs("Wed, 30 Apr 2026 06:00:05 GMT")).toBe(5000);
	});

	test("HTTP-date in the past → 0", () => {
		setSystemTime(new Date("2026-04-30T06:00:00.000Z"));
		expect(parseRetryAfterMs("Wed, 30 Apr 2026 05:59:00 GMT")).toBe(0);
	});
});

describe("test isolation", () => {
	test("original fetch and NEON_API_KEY are restored", () => {
		expect(globalThis.fetch).toBe(originalFetch);
		expect(process.env.NEON_API_KEY).toBe(originalApiKey);
	});
});

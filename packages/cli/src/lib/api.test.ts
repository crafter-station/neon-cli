import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { NeonApiError, neonFetch } from "./api.js";

describe("neonFetch retry/backoff", () => {
	let fetchMock: ReturnType<typeof mock>;

	beforeEach(() => {
		process.env.NEON_API_KEY = "test-key";
		fetchMock = mock(() =>
			Promise.resolve(new Response("{}", { status: 200 })),
		);
		globalThis.fetch = fetchMock as unknown as typeof fetch;
	});

	afterEach(() => {
		delete process.env.NEON_API_KEY;
		mock.restore();
	});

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

	test("429 then 200 → resolves; fetch called twice", async () => {
		const okBody = { projects: [] };
		fetchMock
			.mockResolvedValueOnce(jsonResponse(429, { message: "rate limited" }))
			.mockResolvedValueOnce(jsonResponse(200, okBody));

		const result = await neonFetch("/projects");

		expect(result).toEqual(okBody);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	test("503 then 200 → resolves; fetch called twice", async () => {
		const okBody = { projects: [{ id: "p1" }] };
		fetchMock
			.mockResolvedValueOnce(jsonResponse(503, { message: "unavailable" }))
			.mockResolvedValueOnce(jsonResponse(200, okBody));

		const result = await neonFetch("/projects");

		expect(result).toEqual(okBody);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	test("persistent 429 → NeonApiError after 4 attempts with API message", async () => {
		fetchMock.mockImplementation(() =>
			Promise.resolve(jsonResponse(429, { message: "too many requests" })),
		);

		let caught: unknown;
		try {
			await neonFetch("/projects");
		} catch (e) {
			caught = e;
		}

		expect(caught).toBeInstanceOf(NeonApiError);
		const err = caught as NeonApiError;
		expect(err.status).toBe(429);
		expect(err.message).toBe("too many requests");
		expect(err.body).toEqual({ message: "too many requests" });
		expect(fetchMock).toHaveBeenCalledTimes(4);
	});

	test("non-retryable 400 → throws immediately; fetch once", async () => {
		fetchMock.mockImplementation(() =>
			Promise.resolve(jsonResponse(400, { message: "bad request" })),
		);

		let caught: unknown;
		try {
			await neonFetch("/projects");
		} catch (e) {
			caught = e;
		}

		expect(caught).toBeInstanceOf(NeonApiError);
		const err = caught as NeonApiError;
		expect(err.status).toBe(400);
		expect(err.message).toBe("bad request");
		expect(err.body).toEqual({ message: "bad request" });
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	test("opts.retries: 1 → persistent 429 calls fetch twice", async () => {
		fetchMock.mockImplementation(() =>
			Promise.resolve(jsonResponse(429, { message: "rate limited" })),
		);

		await expect(neonFetch("/projects", { retries: 1 })).rejects.toBeInstanceOf(
			NeonApiError,
		);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	test("Retry-After: 0 honored → 429 then 200; fetch twice", async () => {
		const okBody = { ok: true };
		fetchMock
			.mockResolvedValueOnce(
				jsonResponse(429, { message: "rate limited" }, { "Retry-After": "0" }),
			)
			.mockResolvedValueOnce(jsonResponse(200, okBody));

		const result = await neonFetch("/projects");

		expect(result).toEqual(okBody);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	test("500 then 200 → resolves; fetch called twice", async () => {
		const okBody = { projects: [] };
		fetchMock
			.mockResolvedValueOnce(jsonResponse(500, { message: "internal" }))
			.mockResolvedValueOnce(jsonResponse(200, okBody));

		const result = await neonFetch("/projects");

		expect(result).toEqual(okBody);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});
});

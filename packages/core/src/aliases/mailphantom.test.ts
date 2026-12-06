import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMailphantomClient } from "./mailphantom";

const domains = [
	{ id: 1, name: "shared.example" },
	{ id: 9, name: "custom.example" },
];
const fetchSpy = vi.fn<typeof fetch>();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
	fetchSpy.mockReset();
	vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => vi.unstubAllGlobals());

describe("createMailphantomClient", () => {
	it("checks the bearer token and returns the account email", async () => {
		fetchSpy.mockResolvedValueOnce(json({ data: { email: "ada@example.com" } }));

		await expect(createMailphantomClient({}, "mp-key").verify()).resolves.toEqual({
			label: "ada@example.com",
		});
		expect(fetchSpy).toHaveBeenCalledExactlyOnceWith(
			"https://mailphantom.io/api/account",
			expect.objectContaining({
				method: "GET",
				headers: { Authorization: "Bearer mp-key", Accept: "application/json" },
			}),
		);
	});

	it("reports a rejected key as an auth error", async () => {
		fetchSpy.mockResolvedValueOnce(json({ message: "Unauthenticated." }, 401));
		await expect(createMailphantomClient({}, "mp-key").verify()).rejects.toMatchObject({
			kind: "auth",
			status: 401,
			providerMessage: "Unauthenticated.",
		});
	});

	it("returns the available domain names for the picker", async () => {
		fetchSpy.mockResolvedValueOnce(json({ data: domains }));

		await expect(createMailphantomClient({}, "mp-key").domains?.()).resolves.toEqual({
			options: [
				{ domain: "shared.example", shared: true },
				{ domain: "custom.example", shared: true },
			],
		});
		expect(fetchSpy).toHaveBeenCalledExactlyOnceWith(
			"https://mailphantom.io/api/domains",
			expect.objectContaining({ method: "GET" }),
		);
	});

	it("posts the chosen domain ID and returns the newly created address", async () => {
		fetchSpy
			.mockResolvedValueOnce(json({ data: domains }))
			.mockResolvedValueOnce(json({ data: { email: "fresh@custom.example" } }, 201));
		const client = createMailphantomClient({ domain: "custom.example" }, "mp-key");

		await expect(client.create({ description: "Bramble (example.com)" })).resolves.toEqual({
			address: "fresh@custom.example",
		});
		expect(fetchSpy).toHaveBeenCalledTimes(2);
		expect(fetchSpy).toHaveBeenNthCalledWith(
			1,
			"https://mailphantom.io/api/domains",
			expect.objectContaining({ method: "GET" }),
		);
		expect(fetchSpy).toHaveBeenNthCalledWith(
			2,
			"https://mailphantom.io/api/phantoms",
			expect.objectContaining({
				method: "POST",
				headers: {
					Authorization: "Bearer mp-key",
					Accept: "application/json",
					"Content-Type": "application/json",
				},
			}),
		);
		const body = fetchSpy.mock.calls[1]?.[1]?.body;
		if (!(body instanceof Uint8Array)) throw new Error("Expected a JSON request body.");
		expect(JSON.parse(new TextDecoder().decode(body))).toEqual({
			name: "Bramble (example.com)",
			domain_id: 9,
		});
	});

	it("requires a domain before making a request", async () => {
		await expect(createMailphantomClient({}, "mp-key").create({})).rejects.toMatchObject({
			kind: "config",
		});
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it("stops after the lookup if the selected domain is unavailable", async () => {
		fetchSpy.mockResolvedValueOnce(json({ data: domains }));
		const client = createMailphantomClient({ domain: "removed.example" }, "mp-key");

		await expect(client.create({})).rejects.toMatchObject({ kind: "config" });
		expect(fetchSpy).toHaveBeenCalledExactlyOnceWith(
			"https://mailphantom.io/api/domains",
			expect.objectContaining({ method: "GET" }),
		);
	});
});

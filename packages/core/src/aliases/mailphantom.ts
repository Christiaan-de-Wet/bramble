import { z } from "zod";
import type { HttpTransport } from "../adapters/http";
import { requestVia } from "./http";
import {
	type AliasAccount,
	type AliasClient,
	type AliasDomains,
	AliasError,
	type AliasRequest,
	type AliasResult,
} from "./types";

export const MAILPHANTOM_DEFAULT_BASE_URL = "https://mailphantom.io";

export interface MailphantomConfig {
	baseUrl?: string;
	domain?: string;
}

const EmailResponseSchema = z.object({ data: z.object({ email: z.string() }) });
const DomainsSchema = z.object({
	data: z.array(z.object({ id: z.number().int(), name: z.string() })),
});

export function createMailphantomClient(
	cfg: MailphantomConfig,
	apiKey: string,
	transport?: HttpTransport,
): AliasClient {
	const base = (cfg.baseUrl || MAILPHANTOM_DEFAULT_BASE_URL).replace(/\/+$/, "");
	const headers = {
		Authorization: `Bearer ${apiKey}`,
		Accept: "application/json",
	};
	const call = requestVia(transport);
	const listDomains = () => call(`${base}/api/domains`, { headers }, DomainsSchema);

	return {
		async verify(): Promise<AliasAccount> {
			const account = await call(`${base}/api/account`, { headers }, EmailResponseSchema);
			return { label: account.data.email };
		},

		async domains(): Promise<AliasDomains> {
			const { data } = await listDomains();
			// Mailphantom lists shared and personal domains together. Show each name as returned.
			return { options: data.map(({ name }) => ({ domain: name, shared: true })) };
		},

		async create(req: AliasRequest): Promise<AliasResult> {
			if (!cfg.domain) {
				throw new AliasError("config", "Choose a Mailphantom domain before generating an alias.");
			}
			// Bramble saves the domain name. Mailphantom needs the numeric ID to create an alias.
			const { data } = await listDomains();
			const domain = data.find(({ name }) => name === cfg.domain);
			if (!domain) {
				throw new AliasError(
					"config",
					"The selected Mailphantom domain is unavailable. Check the key and choose a domain in Settings.",
				);
			}
			const phantom = await call(
				`${base}/api/phantoms`,
				{
					method: "POST",
					headers: { ...headers, "Content-Type": "application/json" },
					body: { name: req.description, domain_id: domain.id },
				},
				EmailResponseSchema,
			);
			return { address: phantom.data.email };
		},
	};
}

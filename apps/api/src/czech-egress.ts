import { DurableObject, exports } from "cloudflare:workers";

import { FETCH_TIMEOUT_MS } from "./constants";

export const INFOTABULE_ORIGIN = "https://www.spravazeleznic.cz";

/**
 * Správa železnic's firewall rejects requests from outside the EU, and Cloudflare serves
 * visitors outside the EU from data centers there. This object is created in the EU
 * jurisdiction, so its Infotabule requests leave Cloudflare from an EU data center wherever the
 * API request arrived. EU visitors skip it: their requests already leave from the EU.
 */
export class CzechEgress extends DurableObject<Cloudflare.Env> {
  override async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).origin !== INFOTABULE_ORIGIN) {
      return new Response("Only Infotabule requests are proxied.", { status: 403 });
    }
    return fetch(request, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  }
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Fetches through the EU egress object. Falls back to a direct request where the class is not
 * exported, such as in unit tests that load a scraper without the Worker entrypoint.
 */
export function czechFetch(): FetchLike {
  const namespace = (exports as { CzechEgress?: DurableObjectNamespace<CzechEgress> } | undefined)
    ?.CzechEgress;
  if (!namespace) return (url, init) => fetch(url, init);
  let eu = namespace;
  try {
    eu = namespace.jurisdiction("eu");
  } catch {
    // Local workerd (dev server and tests) implements no jurisdictions and runs everything here.
  }
  // One object handles the boards of visitors outside the EU: requests only wait on I/O, so
  // they run concurrently.
  const stub = eu.getByName("infotabule");
  return (url, init) => stub.fetch(url, init);
}

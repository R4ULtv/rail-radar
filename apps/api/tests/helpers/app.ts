import { app } from "../../src/index";
import { expectDocumentedResponse } from "./contract";
import { createEnv, createExecutionCtx } from "./env";

export { cachedKeys } from "./cache-storage";

/**
 * Send a request through the full Hono app (middleware, routing, error handling) with mock
 * bindings, then settle its `waitUntil` work. Paths resolve against the production origin.
 * Every response is checked against the route's OpenAPI contract, so the spec can't drift.
 */
export async function request(
  path: string,
  init: RequestInit & { ip?: string | null } = {},
  env = createEnv(),
  ctx = createExecutionCtx(),
) {
  const { ip = "203.0.113.7", ...requestInit } = init;
  const headers = new Headers(requestInit.headers);
  if (ip) headers.set("cf-connecting-ip", ip);

  const url = new URL(path, "https://api.railradar24.com").toString();
  const response = await app.request(url, { ...requestInit, headers }, env, ctx);
  await ctx.flush();
  await expectDocumentedResponse(requestInit.method ?? "GET", url, response);
  return { response, env, ctx };
}

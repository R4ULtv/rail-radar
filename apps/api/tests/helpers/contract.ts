import { z, type RouteConfig } from "@hono/zod-openapi";
import { expect } from "vitest";

import { app } from "../../src/index";

type Operation = { method: string; pattern: RegExp; params: number; route: RouteConfig };
type DocumentedResponse = {
  content?: Record<string, { schema?: unknown }>;
};

let operations: Operation[] | undefined;

/** Every documented operation, with its OpenAPI path template compiled to a regex. */
function getOperations() {
  return (operations ??= app.openAPIRegistry.definitions.flatMap((def) => {
    if (def.type !== "route") return [];
    const { path } = def.route;
    const source = path
      .split(/\{[^}]+\}/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("[^/]+");
    return [
      {
        method: def.route.method,
        pattern: new RegExp(`^${source}$`),
        params: path.split("{").length - 1,
        route: def.route,
      },
    ];
  }));
}

/**
 * Check a response against the OpenAPI contract of the operation that served it: the status
 * must be documented, the media type must match, and a JSON or text body must parse with the
 * route's schema without dropping fields. Unrouted paths are skipped.
 */
export async function expectDocumentedResponse(method: string, url: string, response: Response) {
  const { pathname } = new URL(url);
  const operation = getOperations()
    .filter((op) => op.method === method.toLowerCase() && op.pattern.test(pathname))
    // Fixed paths such as /stations/search win over /stations/{id}, as in the router.
    .sort((a, b) => a.params - b.params)[0];
  if (!operation) return;

  const label = `${method.toUpperCase()} ${pathname} → ${response.status}`;
  const responses = operation.route.responses as Record<string, DocumentedResponse | undefined>;
  const documented = responses[response.status] ?? responses.default;
  if (!documented) throw new Error(`${label} is not a documented status`);
  if (method.toUpperCase() === "HEAD") return;

  const mediaType = response.headers.get("Content-Type")?.split(";")[0]?.trim() ?? "";
  const schema = documented.content?.[mediaType]?.schema;
  if (!documented.content?.[mediaType]) {
    throw new Error(`${label} returned undocumented media type "${mediaType}"`);
  }
  // Binary images and the generated spec itself are described with plain JSON Schema.
  if (!(schema instanceof z.ZodType)) return;

  const copy = response.clone();
  const body: unknown = mediaType === "text/plain" ? await copy.text() : await copy.json();
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new Error(`${label} does not match its schema:\n${z.prettifyError(result.error)}`);
  }
  // Zod strips unknown keys, so any difference is a field the spec doesn't describe.
  expect(result.data, `${label} returned fields missing from its schema`).toEqual(body);
}

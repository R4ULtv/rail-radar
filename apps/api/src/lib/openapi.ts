import type { Context, TypedResponse } from "hono";
import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { Env } from "./env";
import { jsonError, parseFilterList } from "./http";

export function createApiRouter() {
  return new OpenAPIHono<Env>({
    defaultHook(result, c) {
      if (!result.success) {
        return jsonError(c, result.error.issues[0]?.message ?? "Invalid request.", 400);
      }
    },
  });
}

export function jsonResponse<T extends z.ZodType>(description: string, schema: T) {
  return { description, content: { "application/json": { schema } } };
}

const apiError = z.object({ error: z.string() }).openapi("ApiError");
export function errorResponse(description: string) {
  return jsonResponse(description, apiError);
}

export const rateLimited = {
  ...errorResponse("Request limit exceeded"),
  headers: {
    "Retry-After": {
      description: "Seconds to wait before retrying",
      schema: { type: "integer" as const },
    },
  },
};
export const internalError = errorResponse("Internal server error");
export const unknownStation = errorResponse("Unknown station ID");

/**
 * Every query follows one convention, the same as c.req.query(): the first value of a repeated
 * parameter wins and an empty value counts as omitted. Fields stay plain Zod schemas, so the
 * OpenAPI document is derived from the rules that validate the request.
 */
export function queryParams<T extends z.ZodObject>(schema: T) {
  return z
    .transform((query: Record<string, string | string[]>): Record<string, unknown> => {
      const values: Record<string, string> = {};
      for (const [name, value] of Object.entries(query)) {
        const first = Array.isArray(value) ? value[0] : value;
        if (first) values[name] = first;
      }
      return values;
    })
    .pipe(schema);
}

const strictNumber = (value: string) => (value.trim() ? Number(value) : Number.NaN);

/**
 * A numeric query parameter, validated and documented by the number schema it wraps. `parse`
 * reads the string, strictly by default; an endpoint that always accepted `parseFloat` input
 * such as `960px` can keep doing so.
 */
export function queryNumber<T extends z.ZodType>(
  schema: T,
  parse: (value: string) => number = strictNumber,
) {
  return z.preprocess((value) => (typeof value === "string" ? parse(value) : value), schema);
}

/** A comma-separated list such as ?country=it,ch: trimmed, lowercased, empty when omitted. */
export function csvList<T extends z.ZodType>(item: T, description: string) {
  return z
    .preprocess(
      (value) => (typeof value === "string" ? parseFilterList(value) : value),
      z.array(item),
    )
    .default([])
    .openapi({ description, param: { style: "form", explode: false } });
}

// GeoJSON collections are serialized once and reused. Hono's body() types the bytes as a
// string; describe their decoded representation for the route without parsing them per request.
export function serializedGeoJson<T extends z.ZodType>(c: Context, body: string, _schema: T) {
  const response: Response = c.body(body, 200, { "Content-Type": "application/geo+json" });
  return response as Response & TypedResponse<z.output<T>, 200, "json">;
}

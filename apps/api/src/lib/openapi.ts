import type { Context, TypedResponse } from "hono";
import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { Env } from "./env";
import { jsonError } from "./http";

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

// c.req.query(name) uses the first occurrence. The Hono validator supplies an array for duplicates.
export const firstQueryValue = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;
export const queryString = z
  .preprocess(firstQueryValue, z.string().optional())
  .openapi({ type: "string" });

/** OpenAPI form serialization for filters like ?country=it,ch. */
export function csvParameter(description: string, values?: readonly string[]) {
  return {
    type: "array" as const,
    items: { type: "string" as const, ...(values && { enum: [...values] }) },
    param: { style: "form" as const, explode: false },
    description,
  };
}

// GeoJSON collections are serialized once and reused. Hono's body() types the bytes as a
// string; describe their decoded representation for the route without parsing them per request.
export function serializedGeoJson<T extends z.ZodType>(c: Context, body: string, _schema: T) {
  const response: Response = c.body(body, 200, { "Content-Type": "application/geo+json" });
  return response as Response & TypedResponse<z.output<T>, 200, "json">;
}

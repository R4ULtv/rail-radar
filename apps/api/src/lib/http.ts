import type { Context, TypedResponse } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

// Distribute a union of upstream error codes so each status remains a distinct RPC response.
type JsonErrorResponse<S extends ContentfulStatusCode> = S extends ContentfulStatusCode
  ? Response & TypedResponse<{ error: string }, S, "json">
  : never;

export function jsonError<S extends ContentfulStatusCode>(
  c: Context,
  error: string,
  status: S,
): JsonErrorResponse<S>;
export function jsonError(c: Context, error: string, status: ContentfulStatusCode) {
  return c.json({ error }, status);
}

export function stationNotFound(c: Context) {
  return jsonError(c, "Station not found. Please try searching for another station.", 404);
}

export function parseFilterList(value: string | undefined): string[] {
  if (!value) return [];

  return value
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
}

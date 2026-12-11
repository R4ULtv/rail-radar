import { createRoute } from "@hono/zod-openapi";
import { getStationLines, lines } from "@repo/data/lines";
import { stationById } from "@repo/data/stations";
import type { Context } from "hono";
import { cache } from "hono/cache";

import { CACHE_TTL } from "../constants";
import { factory, type Env } from "../lib/env";
import { parseFilterList, stationNotFound } from "../lib/http";
import {
  filterLines,
  getLineStops,
  lineFeatureCollectionJson,
  normalizeText,
} from "../lib/line-data";
import {
  createApiRouter,
  jsonResponse,
  errorResponse,
  rateLimited,
  serializedGeoJson,
  internalError,
  unknownStation,
} from "../lib/openapi";
import { rateLimit } from "../middleware/rate-limit";
import {
  lineQuery,
  lineList,
  stationLineList,
  lineCollection,
  stationLineCollection,
} from "../schemas/lines";
import { stationParams } from "../schemas/stations";

const LIST_FILTERS = ["id", "country", "type", "operator", "include"] as const;

/**
 * The request as the filters read it: unknown parameters dropped, list values sorted and
 * deduplicated, so extra or reordered parameters can't be used to skip the cache.
 */
function linesCacheKey(c: Context<Env>): string {
  const url = new URL(c.req.url);
  const key = new URLSearchParams();
  for (const name of LIST_FILTERS) {
    const values = [...new Set(parseFilterList(c.req.query(name)))].sort();
    if (values.length > 0) key.set(name, values.join(","));
  }
  const query = normalizeText(c.req.query("q") ?? "");
  if (query) key.set("q", query);

  return `${url.origin}${url.pathname}?${key.toString()}`;
}

const linesCache = cache({
  cacheName: "lines-cache",
  cacheControl: CACHE_TTL.LINES,
  keyGenerator: linesCacheKey,
});

// Station lookup precedes filter validation so unknown stations consistently receive a 404.
const requireStation = factory.createMiddleware(async (c, next) => {
  if (!stationById.has(c.req.param("id") ?? "")) return stationNotFound(c);
  await next();
});

// Cache hits are free. Only building a new result uses the client's request budget.
const collectionRoute = {
  method: "get" as const,
  path: "/" as const,
  tags: ["Lines"],
  request: { query: lineQuery },
  middleware: [linesCache, rateLimit],
};
const stationRoute = {
  ...collectionRoute,
  middleware: [linesCache, rateLimit, requireStation],
  request: { params: stationParams, query: lineQuery },
};
const errors = { 400: errorResponse("Invalid line filter"), 429: rateLimited, 500: internalError };

export const linesRoutes = createApiRouter().openapi(
  createRoute({
    ...collectionRoute,
    operationId: "listLines",
    summary: "List metro and light rail lines",
    responses: { 200: jsonResponse("Filtered lines with ordered routes", lineList), ...errors },
  }),
  (c) => {
    const filters = c.req.valid("query");
    const selected = filterLines(lines, filters);
    return c.json(
      {
        count: selected.length,
        lines: selected,
        ...(filters.include.includes("stops") ? getLineStops(selected) : {}),
      },
      200,
    );
  },
);

export const linesGeoJsonRoutes = createApiRouter().openapi(
  createRoute({
    ...collectionRoute,
    operationId: "getLinesGeoJson",
    summary: "Get line tracks as GeoJSON",
    responses: {
      200: {
        description: "Line features with full track, or null geometry for unmapped lines",
        content: { "application/geo+json": { schema: lineCollection } },
      },
      ...errors,
    },
  }),
  async (c) => {
    const filters = c.req.valid("query");
    const selected = filterLines(lines, filters);
    const body = await lineFeatureCollectionJson(
      c.env.ASSETS,
      selected,
      filters.include.includes("stops") ? getLineStops(selected) : null,
    );
    return serializedGeoJson(c, body, lineCollection);
  },
);

export const stationLinesRoutes = createApiRouter()
  .openapi(
    createRoute({
      ...stationRoute,
      path: "/{id}/lines",
      operationId: "getStationLines",
      summary: "List lines serving a station",
      responses: {
        200: jsonResponse("Serving lines with their stops and connections", stationLineList),
        ...errors,
        404: unknownStation,
      },
    }),
    (c) => {
      const { id } = c.req.valid("param");
      const selected = filterLines(getStationLines(id), c.req.valid("query"));
      return c.json({ count: selected.length, lines: selected, ...getLineStops(selected) }, 200);
    },
  )
  .openapi(
    createRoute({
      ...stationRoute,
      path: "/{id}/lines.geojson",
      operationId: "getStationLinesGeoJson",
      summary: "Get tracks of lines serving a station",
      responses: {
        200: {
          description: "Serving lines with full track, stops and connections",
          content: { "application/geo+json": { schema: stationLineCollection } },
        },
        ...errors,
        404: unknownStation,
      },
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const selected = filterLines(getStationLines(id), c.req.valid("query"));
      const body = await lineFeatureCollectionJson(c.env.ASSETS, selected, getLineStops(selected));
      return serializedGeoJson(c, body, stationLineCollection);
    },
  );

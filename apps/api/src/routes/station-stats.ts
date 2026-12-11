import { createRoute, z } from "@hono/zod-openapi";
import { stationById } from "@repo/data/stations";
import { cache } from "hono/cache";

import { getStationStats } from "../analytics";
import { logRequestError } from "../lib/error-logging";
import { jsonError, stationNotFound } from "../lib/http";
import {
  createApiRouter,
  errorResponse,
  jsonResponse,
  rateLimited,
  unknownStation,
} from "../lib/openapi";
import { STATION_STATS_CACHE_CONTROL } from "../lib/top-station-cache";
import { rateLimit } from "../middleware/rate-limit";
import { period, periodQuery, stationParams, visitCounts } from "../schemas/stations";

const nullableVisits = visitCounts.nullable().openapi("StationVisitCounts");

const stats = z
  .object({
    timestamp: z.iso.datetime(),
    period,
    station: nullableVisits.describe("Visit counts for the requested station, if available."),
    topStation: nullableVisits.describe(
      "Station with the most unique visitors in this period, if available.",
    ),
    comparison: z.object({
      percentage: z
        .number()
        .nullable()
        .describe("Unique visitors as a percentage of the top station's, if available."),
      isTopStation: z.boolean(),
    }),
  })
  .openapi("StationStats");

const route = createRoute({
  method: "get",
  path: "/{id}/stats",
  operationId: "getStationStats",
  summary: "Compare a station’s visits with the most visited station",
  middleware: [
    rateLimit,
    cache({ cacheName: "analytics-cache", cacheControl: STATION_STATS_CACHE_CONTROL }),
  ] as const,
  tags: ["Stations"],
  request: { params: stationParams, query: periodQuery },
  responses: {
    200: jsonResponse("Station visit statistics", stats),
    400: errorResponse("Invalid or repeated period"),
    404: unknownStation,
    429: rateLimited,
    500: errorResponse("Unable to retrieve station statistics"),
  },
});

export const stationStatsRoutes = createApiRouter().openapi(route, async (c) => {
  const { id } = c.req.valid("param");
  if (!stationById.has(id)) {
    return stationNotFound(c);
  }

  const { period } = c.req.valid("query");

  try {
    const { station: stationStats, topStation } = await getStationStats(
      c.env.CLOUDFLARE_ACCOUNT_ID,
      c.env.CLOUDFLARE_API_TOKEN,
      id,
      period,
    );

    const isTopStation =
      stationStats && topStation ? stationStats.stationId === topStation.stationId : false;

    const percentage =
      stationStats && topStation && topStation.uniqueVisitors > 0
        ? Math.round((stationStats.uniqueVisitors / topStation.uniqueVisitors) * 10000) / 100
        : null;

    return c.json(
      {
        timestamp: new Date().toISOString(),
        period,
        station: stationStats,
        topStation,
        comparison: {
          percentage,
          isTopStation,
        },
      },
      200,
    );
  } catch (error) {
    logRequestError(c, error, "Station statistics query failed", { stationId: id, period });
    return jsonError(c, "Unable to fetch analytics data. Please try again later.", 500);
  }
});

import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { COUNTRY_CODES } from "@repo/data/countries";
import { stationById } from "@repo/data/stations";
import { cache } from "hono/cache";

import { getStationStats } from "../analytics";
import { INVALID_PERIOD_MESSAGE, VALID_PERIODS } from "../constants";
import type { Env } from "../lib/env";
import { logRequestError } from "../lib/error-logging";
import { jsonError, stationNotFound } from "../lib/http";
import { STATION_STATS_CACHE_CONTROL } from "../lib/top-station-cache";
import { rateLimit } from "../middleware/rate-limit";

const period = z.enum(VALID_PERIODS);
const visitCounts = z
  .object({
    stationId: z.string(),
    stationName: z.string(),
    country: z.enum(COUNTRY_CODES).nullable(),
    visits: z.number(),
    uniqueVisitors: z.number(),
  })
  .nullable()
  .openapi("StationVisitCounts");

const stats = z
  .object({
    timestamp: z.iso.datetime(),
    period,
    station: visitCounts.describe("Visit counts for the requested station, if available."),
    topStation: visitCounts.describe(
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

const errorContent = {
  "application/json": { schema: z.object({ error: z.string() }).openapi("ApiError") },
};

const route = createRoute({
  method: "get",
  path: "/{id}/stats",
  operationId: "getStationStats",
  summary: "Compare a station’s visits with the most visited station",
  middleware: [
    rateLimit,
    cache({ cacheName: "analytics-cache", cacheControl: STATION_STATS_CACHE_CONTROL }),
  ] as const,
  request: {
    params: z.object({
      id: z.string().openapi({ description: "Rail Radar station ID", example: "CH03000" }),
    }),
    query: z.object({ period: period.default("day").describe("Time window for visit counts") }),
  },
  responses: {
    200: {
      description: "Station visit statistics",
      content: { "application/json": { schema: stats } },
    },
    400: { description: "Invalid or repeated period", content: errorContent },
    404: { description: "Unknown station ID", content: errorContent },
    429: {
      description: "Request limit exceeded",
      headers: {
        "Retry-After": {
          description: "Seconds to wait before retrying",
          schema: { type: "integer" },
        },
      },
      content: errorContent,
    },
    500: { description: "Unable to retrieve station statistics", content: errorContent },
  },
});

export const stationStatsRoutes = new OpenAPIHono<Env>().openapi(
  route,
  async (c) => {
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
  },
  (result, c) => {
    if (!result.success) return jsonError(c, INVALID_PERIOD_MESSAGE, 400);
  },
);

import { createRoute, z } from "@hono/zod-openapi";
import { cache } from "hono/cache";

import { getAnalyticsOverview } from "../analytics";
import { CACHE_TTL } from "../constants";
import { logRequestError } from "../lib/error-logging";
import { jsonError } from "../lib/http";
import { createApiRouter, jsonResponse, errorResponse, rateLimited } from "../lib/openapi";
import { rateLimit } from "../middleware/rate-limit";
import { country } from "../schemas/stations";

export const analyticsRoutes = createApiRouter().openapi(
  createRoute({
    method: "get",
    path: "/overview",
    operationId: "getAnalyticsOverview",
    tags: ["Analytics"],
    summary: "Get total station visits and a breakdown by country",
    responses: {
      200: jsonResponse(
        "Global station visits",
        z
          .object({
            timestamp: z.iso.datetime(),
            totalVisits: z.number(),
            uniqueVisitors: z.number(),
            arrivalsCount: z.number(),
            departuresCount: z.number(),
            stationsVisited: z.number(),
            countries: z.array(
              z.object({
                country,
                visits: z.number(),
                uniqueVisitors: z.number(),
                stationsVisited: z.number(),
              }),
            ),
          })
          .openapi("AnalyticsOverview"),
      ),
      429: rateLimited,
      500: errorResponse("Unable to query analytics"),
    },
    middleware: [
      rateLimit,
      cache({
        cacheName: "analytics-cache",
        cacheControl: CACHE_TTL.ANALYTICS,
      }),
    ] as const,
  }),
  async (c) => {
    try {
      const overview = await getAnalyticsOverview(
        c.env.CLOUDFLARE_ACCOUNT_ID,
        c.env.CLOUDFLARE_API_TOKEN,
      );

      return c.json(
        {
          timestamp: new Date().toISOString(),
          ...overview,
        },
        200,
      );
    } catch (error) {
      logRequestError(c, error, "Analytics overview query failed");
      return jsonError(c, "Unable to fetch analytics data. Please try again later.", 500);
    }
  },
);

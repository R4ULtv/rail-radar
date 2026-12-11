import { createRoute, z } from "@hono/zod-openapi";
import { getCountry, type CountryCode } from "@repo/data/countries";
import { stationById, stations } from "@repo/data/stations";
import { cache } from "hono/cache";

import {
  getTrendingStations,
  getProviderByStationId,
  recordProviderMetric,
  recordStationVisit,
} from "../analytics";
import {
  CACHE_TTL,
  INVALID_PERIOD_MESSAGE,
  STATION_SEARCH_LIMIT,
  type Period,
  TRENDING_LIMIT,
} from "../constants";
import { logRequestError } from "../lib/error-logging";
import { jsonError, stationNotFound } from "../lib/http";
import { findNearestLiveStation, NEAREST_STATION_MAX_KM } from "../lib/nearest-station";
import {
  createApiRouter,
  jsonResponse,
  errorResponse,
  firstQueryValue,
  queryString,
  rateLimited,
  unknownStation,
} from "../lib/openapi";
import { rateLimit, stationRateLimit } from "../middleware/rate-limit";
import { stationSearchCache } from "../middleware/station-search-cache";
import {
  country as countryCode,
  geo,
  periodQuery,
  station,
  stationParams,
  trainBoard,
  trending,
} from "../schemas/stations";
import { getScraperForStation, ScraperError } from "../scrapers";
import { createStationSearch } from "../search";

let searchStations: ReturnType<typeof createStationSearch> | undefined;

function getSearchResults(query: string | undefined) {
  searchStations ??= createStationSearch(stations);
  return searchStations(query ?? "", STATION_SEARCH_LIMIT);
}

function mapTrendingStation(stationId: string) {
  const station = stationById.get(stationId);

  return {
    geo: station?.geo ?? null,
    type: station?.type ?? "rail",
    importance: station?.importance ?? 4,
  };
}

async function createTrendingResponse(
  accountId: string,
  apiToken: string,
  period: Period,
  country?: CountryCode,
) {
  const trending = await getTrendingStations(
    accountId,
    apiToken,
    period,
    TRENDING_LIMIT,
    country,
    "uniqueVisitors",
  );

  return {
    timestamp: new Date().toISOString(),
    period,
    stations: trending.map((station) => ({
      ...station,
      ...mapTrendingStation(station.stationId),
    })),
  };
}

const analyticsCache = cache({ cacheName: "analytics-cache", cacheControl: CACHE_TTL.ANALYTICS });
const analyticsErrors = {
  400: errorResponse("Invalid analytics filter"),
  429: rateLimited,
  500: errorResponse("Unable to query analytics"),
};
const coordinateError = "Invalid coordinates. Provide lat and lng in decimal degrees.";
function coordinate(limit: number) {
  return z
    .preprocess(
      firstQueryValue,
      z
        .string({ error: coordinateError })
        .min(1, coordinateError)
        .transform(Number)
        .pipe(
          z
            .number({ error: coordinateError })
            .min(-limit, coordinateError)
            .max(limit, coordinateError),
        ),
    )
    .openapi({ type: "number", minimum: -limit, maximum: limit });
}

const boardType = z
  .enum(["arrivals", "departures"], { error: 'Invalid type. Must be "arrivals" or "departures".' })
  .default("departures");

export const stationsRoutes = createApiRouter()
  .openapi(
    createRoute({
      method: "get",
      path: "/search",
      operationId: "searchStations",
      tags: ["Stations"],
      summary: "Search stations by name, alias or ID",
      request: {
        query: z.object({
          q: queryString.describe(
            "Station name or exact ID. Empty and one-character searches return no matches.",
          ),
        }),
      },
      middleware: [rateLimit, stationSearchCache] as const,
      responses: {
        200: jsonResponse(
          `Up to ${STATION_SEARCH_LIMIT} matching stations`,
          z.array(station).max(STATION_SEARCH_LIMIT),
        ),
        429: rateLimited,
      },
    }),
    (c) => c.json(getSearchResults(c.req.valid("query").q), 200),
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/nearest",
      operationId: "getNearestStation",
      tags: ["Stations"],
      summary: "Find the nearest station with live departures",
      request: { query: z.object({ lat: coordinate(90), lng: coordinate(180) }) },
      middleware: [rateLimit],
      responses: {
        200: jsonResponse(
          "Nearest station and distance in kilometres",
          station
            .extend({ type: z.literal("rail"), geo, distance: z.number() })
            .openapi("NearestStation"),
        ),
        400: errorResponse(coordinateError),
        404: errorResponse(`No live station within ${NEAREST_STATION_MAX_KM} km`),
        429: rateLimited,
      },
    }),
    (c) => {
      const { lat, lng } = c.req.valid("query");
      // Each answer belongs to one position, so neither browsers nor the edge keep it.
      c.header("Cache-Control", "no-store");

      const station = findNearestLiveStation(lat, lng);
      if (!station) {
        return jsonError(
          c,
          `No station with live departures within ${NEAREST_STATION_MAX_KM} km of you.`,
          404,
        );
      }
      return c.json(station, 200);
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/trending",
      operationId: "getTrendingStations",
      tags: ["Stations"],
      summary: "Rank stations by unique visitors",
      request: { query: periodQuery },
      middleware: [rateLimit, analyticsCache] as const,
      responses: {
        200: jsonResponse("Trending stations ranked by unique visitors", trending),
        ...analyticsErrors,
      },
    }),
    async (c) => {
      const { period } = c.req.valid("query");

      try {
        return c.json(
          await createTrendingResponse(
            c.env.CLOUDFLARE_ACCOUNT_ID,
            c.env.CLOUDFLARE_API_TOKEN,
            period,
          ),
          200,
        );
      } catch (error) {
        logRequestError(c, error, "Trending stations query failed", { period });
        return jsonError(c, "Unable to fetch analytics data. Please try again later.", 500);
      }
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/trending/{country}",
      operationId: "getCountryTrendingStations",
      tags: ["Stations"],
      summary: "Rank stations within a country",
      request: { params: z.object({ country: countryCode }), query: periodQuery },
      middleware: [rateLimit, analyticsCache] as const,
      responses: {
        200: jsonResponse(
          "Trending stations ranked by unique visitors",
          trending.extend({ country: countryCode }),
        ),
        ...analyticsErrors,
      },
    }),
    async (c) => {
      const { country } = c.req.valid("param");
      const { period } = c.req.valid("query");

      try {
        return c.json(
          {
            ...(await createTrendingResponse(
              c.env.CLOUDFLARE_ACCOUNT_ID,
              c.env.CLOUDFLARE_API_TOKEN,
              period,
              country,
            )),
            country,
          },
          200,
        );
      } catch (error) {
        logRequestError(c, error, "Country trending stations query failed", { country, period });
        return jsonError(c, "Unable to fetch analytics data. Please try again later.", 500);
      }
    },
    (result, c) => {
      if (result.success) return;
      // This route historically reports an invalid country before an invalid period.
      const country = countryCode.safeParse(c.req.param("country"));
      return jsonError(
        c,
        country.success ? INVALID_PERIOD_MESSAGE : country.error.issues[0]!.message,
        400,
      );
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/{id}",
      operationId: "getStationBoard",
      tags: ["Stations"],
      summary: "Get live train arrivals or departures",
      request: { params: stationParams, query: z.object({ type: boardType }) },
      responses: {
        200: jsonResponse("Live station board", trainBoard),
        400: errorResponse("Invalid board type or unsupported station"),
        404: unknownStation,
        429: rateLimited,
        500: errorResponse("Unable to load train data"),
        502: errorResponse("Invalid upstream response"),
        503: errorResponse("Train provider unavailable"),
        504: errorResponse("Train provider timed out"),
        default: errorResponse("Train provider request failed"),
      },
      middleware: [
        rateLimit,
        stationRateLimit,
        async (c, next) => {
          // A cache hit skips OpenAPIHono's handler validators. Validate before lookup so
          // cached visits use the same board type and invalid requests never touch the cache.
          const values = c.req.queries("type");
          const type = boardType.safeParse(values?.length === 1 ? values[0] : values);
          if (!type.success) return jsonError(c, type.error.issues[0]!.message, 400);

          await next();
          if (c.res.status !== 200) return;

          const station = stationById.get(c.req.param("id") ?? "");
          if (!station) return;

          const country = getCountry(station.id) ?? "";
          const ip = c.get("clientIp");

          c.executionCtx.waitUntil(
            recordStationVisit(
              c.env.STATION_ANALYTICS,
              {
                stationId: station.id,
                stationName: station.name,
                ip,
                type: type.data,
                country,
              },
              c.env.IP_HASH_PEPPER,
            ),
          );
        },
        cache({
          cacheName: "stations-cache",
          cacheControl: CACHE_TTL.STATION_DATA,
        }),
      ] as const,
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const station = stationById.get(id);

      if (!station) {
        return stationNotFound(c);
      }

      if (station.type !== "rail") {
        return jsonError(c, "Only rail stations are supported.", 400);
      }

      const { type } = c.req.valid("query");
      const provider = getProviderByStationId(id);
      const country = getCountry(station.id) ?? "";
      const scraper = getScraperForStation(id);

      if (!scraper) {
        return jsonError(c, "Unsupported station region.", 400);
      }

      try {
        const { trains, info, timing } = await scraper(id, type, c.env);

        if (provider) {
          c.executionCtx.waitUntil(
            recordProviderMetric(c.env.PROVIDER_ANALYTICS, {
              provider,
              source: "live",
              result: "success",
              requestType: type,
              stationId: station.id,
              country,
              fetchMs: timing.fetchMs,
              statusCode: 200,
            }),
          );
        }

        return c.json(
          {
            id: station.id,
            name: station.name,
            geo: station.geo,
            timestamp: new Date().toISOString(),
            info,
            trains,
          },
          200,
        );
      } catch (error) {
        logRequestError(c, error, "Station train data request failed", {
          stationId: station.id,
          provider,
          country,
          requestType: type,
        });

        if (error instanceof ScraperError) {
          if (provider) {
            c.executionCtx.waitUntil(
              recordProviderMetric(c.env.PROVIDER_ANALYTICS, {
                provider,
                source: "live",
                result: error.statusCode === 504 ? "timeout" : "error",
                requestType: type,
                stationId: station.id,
                country,
                fetchMs: error.timing?.fetchMs ?? null,
                statusCode: error.statusCode,
              }),
            );
          }

          return jsonError(c, error.message, error.statusCode);
        }

        if (provider) {
          c.executionCtx.waitUntil(
            recordProviderMetric(c.env.PROVIDER_ANALYTICS, {
              provider,
              source: "live",
              result: "error",
              requestType: type,
              stationId: station.id,
              country,
              statusCode: 500,
            }),
          );
        }

        return jsonError(c, "Unable to load train data. Please try again in a moment.", 500);
      }
    },
  );

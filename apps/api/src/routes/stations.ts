import { cache } from "hono/cache";

import { getCountry, type CountryCode } from "@repo/data/countries";
import { stationById, stations } from "@repo/data/stations";

import {
  getTrendingStations,
  getProviderByStationId,
  getStationStats,
  recordProviderMetric,
  recordStationVisit,
} from "../analytics";
import { CACHE_TTL, STATION_SEARCH_LIMIT, type Period, TRENDING_LIMIT } from "../constants";
import { factory } from "../lib/env";
import { logRequestError } from "../lib/error-logging";
import { jsonError } from "../lib/http";
import { findNearestLiveStation, NEAREST_STATION_MAX_KM } from "../lib/nearest-station";
import { STATION_STATS_CACHE_CONTROL } from "../lib/top-station-cache";
import { countryParamValidator, periodValidator, trainTypeValidator } from "../lib/validators";
import { rateLimit, stationRateLimit } from "../middleware/rate-limit";
import { stationSearchCache } from "../middleware/station-search-cache";
import { createStationSearch } from "../search";
import { getScraperForStation, ScraperError } from "../scrapers";

let searchStations: ReturnType<typeof createStationSearch> | undefined;

function stationNotFound(c: Parameters<typeof jsonError>[0]) {
  return jsonError(c, "Station not found. Please try searching for another station.", 404);
}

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
    ...(country ? { country } : {}),
    stations: trending.map((station) => ({
      ...station,
      ...mapTrendingStation(station.stationId),
    })),
  };
}

export const stationsRoutes = factory
  .createApp()
  .get("/search", rateLimit, stationSearchCache, (c) => {
    return c.json(getSearchResults(c.req.query("q")));
  })
  .get("/nearest", rateLimit, (c) => {
    const lat = Number(c.req.query("lat"));
    const lng = Number(c.req.query("lng"));
    // Number("") is 0, so a missing parameter must not pass as the equator or meridian.
    if (
      !c.req.query("lat") ||
      !c.req.query("lng") ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180
    ) {
      return jsonError(c, "Invalid coordinates. Provide lat and lng in decimal degrees.", 400);
    }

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
    return c.json(station);
  })
  .get(
    "/trending",
    rateLimit,
    cache({
      cacheName: "analytics-cache",
      cacheControl: CACHE_TTL.ANALYTICS,
    }),
    periodValidator,
    async (c) => {
      const { period } = c.req.valid("query");

      try {
        return c.json(
          await createTrendingResponse(
            c.env.CLOUDFLARE_ACCOUNT_ID,
            c.env.CLOUDFLARE_API_TOKEN,
            period,
          ),
        );
      } catch (error) {
        logRequestError(c, error, "Trending stations query failed", { period });
        return jsonError(c, "Unable to fetch analytics data. Please try again later.", 500);
      }
    },
  )
  .get(
    "/trending/:country",
    rateLimit,
    cache({
      cacheName: "analytics-cache",
      cacheControl: CACHE_TTL.ANALYTICS,
    }),
    countryParamValidator,
    periodValidator,
    async (c) => {
      const { country } = c.req.valid("param");
      const { period } = c.req.valid("query");

      try {
        return c.json(
          await createTrendingResponse(
            c.env.CLOUDFLARE_ACCOUNT_ID,
            c.env.CLOUDFLARE_API_TOKEN,
            period,
            country,
          ),
        );
      } catch (error) {
        logRequestError(c, error, "Country trending stations query failed", { country, period });
        return jsonError(c, "Unable to fetch analytics data. Please try again later.", 500);
      }
    },
  )
  .get(
    "/:id/stats",
    rateLimit,
    cache({
      cacheName: "analytics-cache",
      cacheControl: STATION_STATS_CACHE_CONTROL,
    }),
    periodValidator,
    async (c) => {
      const id = c.req.param("id");
      const station = stationById.get(id);

      if (!station) {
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

        return c.json({
          timestamp: new Date().toISOString(),
          period,
          station: stationStats,
          topStation,
          comparison: {
            percentage,
            isTopStation,
          },
        });
      } catch (error) {
        logRequestError(c, error, "Station statistics query failed", { stationId: id, period });
        return jsonError(c, "Unable to fetch analytics data. Please try again later.", 500);
      }
    },
  )
  .get(
    "/:id",
    rateLimit,
    stationRateLimit,
    trainTypeValidator,
    async (c, next) => {
      await next();

      if (c.res.status !== 200) {
        return;
      }

      const id = c.req.param("id");
      const station = stationById.get(id);

      if (!station) {
        return;
      }

      const { type } = c.req.valid("query");
      const country = getCountry(station.id) ?? "";
      const ip = c.get("clientIp");

      c.executionCtx.waitUntil(
        recordStationVisit(
          c.env.STATION_ANALYTICS,
          {
            stationId: station.id,
            stationName: station.name,
            ip,
            type,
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
    async (c) => {
      const id = c.req.param("id");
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

        return c.json({
          id: station.id,
          name: station.name,
          geo: station.geo,
          timestamp: new Date().toISOString(),
          info,
          trains,
        });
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

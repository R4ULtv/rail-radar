import { createRoute, z } from "@hono/zod-openapi";
import { getCountry } from "@repo/data/countries";
import { stationsGeoJSON } from "@repo/data/stations";
import { cache } from "hono/cache";

import { CACHE_TTL } from "../constants";
import { createApiRouter, errorResponse, firstQueryValue, serializedGeoJson } from "../lib/openapi";
import { country, position, stationProperties, stationType } from "../schemas/stations";

let stationsGeoJSONBody: string | undefined;
function getStationsGeoJSONBody() {
  return (stationsGeoJSONBody ??= JSON.stringify(stationsGeoJSON));
}

const collection = z
  .object({
    type: z.literal("FeatureCollection"),
    features: z.array(
      z.object({
        type: z.literal("Feature"),
        properties: stationProperties,
        geometry: z.object({
          type: z.literal("Point"),
          coordinates: position,
        }),
      }),
    ),
  })
  .openapi("StationCollection");

// Empty filters select the full registry, like an omitted query parameter.
const optionalFilter = (value: string | string[] | undefined) => {
  const first = firstQueryValue(value);
  return first === "" ? undefined : first;
};
export const stationsGeoJsonRoutes = createApiRouter().openapi(
  createRoute({
    method: "get",
    path: "/",
    operationId: "getStationsGeoJson",
    tags: ["Stations"],
    summary: "Get station locations as GeoJSON",
    middleware: [cache({ cacheName: "stations-geojson-cache", cacheControl: CACHE_TTL.GEOJSON })],
    request: {
      query: z.object({
        type: z.preprocess(
          optionalFilter,
          z
            .enum(stationType.options, {
              error: 'Invalid type. Must be "rail", "metro", "light", or "freight".',
            })
            .optional(),
        ),
        country: z.preprocess(optionalFilter, country.optional()),
      }),
    },
    responses: {
      200: {
        description: "Station points in longitude, latitude order",
        content: { "application/geo+json": { schema: collection } },
      },
      400: errorResponse("Invalid station type or country"),
    },
  }),
  (c) => {
    const { type: typeFilter, country: countryFilter } = c.req.valid("query");
    c.header("Cache-Control", CACHE_TTL.GEOJSON);

    if (!typeFilter && !countryFilter) {
      return serializedGeoJson(c, getStationsGeoJSONBody(), collection);
    }

    const features = stationsGeoJSON.features.filter((feature) => {
      if (typeFilter && feature.properties.type !== typeFilter) return false;
      if (countryFilter && getCountry(feature.properties.id) !== countryFilter) return false;
      return true;
    });

    return serializedGeoJson(
      c,
      JSON.stringify({ type: "FeatureCollection", features }),
      collection,
    );
  },
);

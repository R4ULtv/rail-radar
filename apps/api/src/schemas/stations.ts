import { z } from "@hono/zod-openapi";
import { COUNTRY_CODES } from "@repo/data/countries";
import { INVALID_PERIOD_MESSAGE, VALID_PERIODS } from "../constants";
import { queryParams } from "../lib/openapi";

export const country = z.enum(COUNTRY_CODES, {
  error: `Invalid country. Must be one of: ${COUNTRY_CODES.join(", ")}`,
});
export const stationParams = z.object({
  id: z.string().openapi({ description: "Rail Radar station ID", example: "CH03000" }),
});
export const period = z.enum(VALID_PERIODS, { error: INVALID_PERIOD_MESSAGE });
export const periodQuery = queryParams(
  z.object({ period: period.default("day").describe("Time window for visit counts") }),
);

export const position = z
  .tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])
  .openapi({ minItems: 2, maxItems: 2, description: "Longitude and latitude, in degrees" });
export const geo = z.object({ lat: z.number(), lng: z.number() });
export const stationType = z.enum(["rail", "metro", "light", "freight"]);
export const stationProperties = z.object({
  id: z.string(),
  name: z.string(),
  type: stationType,
  importance: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  kind: z.enum(["marshalling", "intermodal", "port"]).optional(),
  hub: z.string().optional(),
});
export const station = stationProperties.extend({ geo: geo.optional() }).openapi("Station");

export const visitCounts = z.object({
  stationId: z.string(),
  stationName: z.string(),
  country: country.nullable(),
  visits: z.number(),
  uniqueVisitors: z.number(),
});

export const trending = z.object({
  timestamp: z.iso.datetime(),
  period,
  stations: z.array(
    visitCounts.extend({
      geo: geo.nullable(),
      type: stationType,
      importance: stationProperties.shape.importance,
    }),
  ),
});

export const trainBoard = z
  .object({
    id: z.string(),
    name: z.string(),
    geo: geo.optional(),
    timestamp: z.iso.datetime(),
    info: z.string().nullable(),
    trains: z.array(
      z
        .object({
          brand: z.string().nullable(),
          category: z.string().nullable(),
          trainNumber: z.string(),
          origin: z.string().optional(),
          destination: z.string().optional(),
          scheduledTime: z.string(),
          delay: z.number().nullable().describe("Delay in minutes"),
          platform: z.string().nullable(),
          status: z.enum(["incoming", "departing", "cancelled"]).nullable(),
          info: z.string().nullable(),
        })
        .openapi("Train"),
    ),
  })
  .openapi("TrainBoard");

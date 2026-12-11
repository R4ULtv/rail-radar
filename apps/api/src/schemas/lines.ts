import { z } from "@hono/zod-openapi";
import { COUNTRY_CODES } from "@repo/data/countries";
import { parseLineFilters } from "../lib/line-data";
import { csvParameter, queryString } from "../lib/openapi";
import { geo, position, stationProperties } from "./stations";

export const lineQuery = z
  .object({
    id: queryString.openapi(csvParameter("Line IDs")),
    q: queryString.describe("Search line IDs, names and route codes"),
    country: queryString.openapi(csvParameter("Countries", COUNTRY_CODES)),
    type: queryString.openapi(csvParameter("Line types", ["metro", "light"])),
    operator: queryString.openapi(csvParameter("Operator slugs")),
    include: queryString.openapi(
      csvParameter("Include stop details and connecting lines", ["stops"]),
    ),
  })
  .transform((query, ctx) => {
    const result = parseLineFilters((name) => query[name]);
    if (result.error === null) return result.filters;
    ctx.addIssue({ code: "custom", message: result.error });
    return z.NEVER;
  });

const summary = z.object({
  id: z.string(),
  code: z.string().nullable(),
  name: z.string(),
  type: z.enum(["metro", "light"]),
  color: z.string().nullable(),
});
const line = summary
  .extend({
    description: z.string().optional(),
    operator: z.string().nullable(),
    routes: z.array(z.object({ code: z.string().optional(), stations: z.array(z.string()) })),
    service: z
      .array(
        z.object({
          days: z.string().describe("Day or day range, e.g. mon-fri"),
          from: z.string().nullable(),
          to: z.string().nullable(),
          every: z.tuple([z.number(), z.number()]).openapi({
            minItems: 2,
            maxItems: 2,
            description: "Minimum and maximum headway in minutes",
          }),
        }),
      )
      .optional(),
  })
  .openapi("Line");

const lineStops = z.object({
  stops: z.record(
    z.string(),
    stationProperties
      .pick({ name: true, type: true, importance: true })
      .extend({ geo: geo.optional(), lines: z.array(z.string()) }),
  ),
  connections: z.array(summary),
});
const list = z.object({ count: z.number(), lines: z.array(line) });
const collection = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(
    z.object({
      type: z.literal("Feature"),
      id: z.string(),
      properties: line,
      geometry: z
        .object({
          type: z.literal("MultiLineString"),
          coordinates: z.array(z.array(position).min(2)).min(1),
        })
        .nullable(),
    }),
  ),
});
export const lineList = list.extend(lineStops.partial().shape).openapi("LineList");
export const stationLineList = list.extend(lineStops.shape).openapi("StationLineList");
export const lineCollection = collection
  .extend(lineStops.partial().shape)
  .openapi("LineCollection");
export const stationLineCollection = collection
  .extend(lineStops.shape)
  .openapi("StationLineCollection");

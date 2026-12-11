import { z } from "@hono/zod-openapi";
import { lineById } from "@repo/data/lines";
import { operators } from "@repo/data/operators";
import type { Line, Weekday } from "@repo/data/types";
import { csvList, queryParams } from "../lib/openapi";
import { country, geo, position, stationProperties } from "./stations";

const LINE_TYPES = ["metro", "light"] as const satisfies readonly Line["type"][];
// Slugs only: an enum of every operator would bloat the document; GET /operators lists them.
const operatorSlugs = new Set(operators.map((operator) => operator.slug));

export const lineQuery = queryParams(
  z.object({
    id: csvList(
      z
        .string()
        .refine((id) => lineById.has(id), "Invalid id. Must be known line IDs; see GET /lines."),
      "Line IDs",
    ),
    q: z.string().optional().describe("Search line IDs, names and route codes"),
    country: csvList(country, "Countries"),
    type: csvList(
      z.enum(LINE_TYPES, { error: `Invalid type. Must be one of: ${LINE_TYPES.join(", ")}` }),
      "Line types",
    ),
    operator: csvList(
      z
        .string()
        .refine(
          (slug) => operatorSlugs.has(slug),
          "Invalid operator. Must be a known operator slug; see GET /operators.",
        ),
      "Operator slugs",
    ),
    include: csvList(
      z.enum(["stops"], { error: "Invalid include. Must be one of: stops" }),
      "Include stop details and connecting lines",
    ),
  }),
);
export type LineFilters = z.output<typeof lineQuery>;

const weekday = z.enum([
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
] as const satisfies readonly Weekday[]);

const summary = z.object({
  id: z.string(),
  code: z.string().nullable(),
  name: z.string(),
  type: z.enum(LINE_TYPES),
  color: z.string().nullable(),
});
export const line = summary
  .extend({
    description: z.string().optional(),
    operator: z.string().nullable(),
    routes: z.array(z.object({ code: z.string().optional(), stations: z.array(z.string()) })),
    service: z
      .array(
        z.object({
          days: z
            .union([weekday, z.templateLiteral([weekday, "-", weekday])])
            .describe("Day or day range, e.g. mon-fri"),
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

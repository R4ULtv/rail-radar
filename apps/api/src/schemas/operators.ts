import { z } from "@hono/zod-openapi";
import { COUNTRY_CODES } from "@repo/data/countries";
import type { OperatorCountry, OperatorType, ServiceType } from "@repo/data/operators";

export const OPERATOR_COUNTRIES = [
  "international",
  ...COUNTRY_CODES,
] as const satisfies readonly OperatorCountry[];
export const OPERATOR_TYPES = [
  "passenger",
  "freight",
  "metro",
  "light-rail",
] as const satisfies readonly OperatorType[];
export const SERVICE_TYPES = [
  "high-speed",
  "intercity",
  "regional",
  "commuter",
  "night-train",
  "international",
  "scenic",
  "intermodal",
  "wagonload",
  "block-train",
] as const satisfies readonly ServiceType[];

export const operatorSchema = z
  .object({
    slug: z.string(),
    name: z.string(),
    logoPath: z.string(),
    countries: z.array(z.enum(OPERATOR_COUNTRIES)),
    operatorTypes: z.array(z.enum(OPERATOR_TYPES)),
    bounds: z.tuple([z.number(), z.number(), z.number(), z.number()]).openapi({
      minItems: 4,
      maxItems: 4,
      description: "West, south, east and north bounds, in degrees",
    }),
    description: z.string(),
    website: z.string(),
    founded: z.number().nullable(),
    headquarters: z.string().nullable(),
    networkKm: z.number().nullable(),
    annualPassengers: z.number().nullable(),
    serviceTypes: z.array(z.enum(SERVICE_TYPES)),
    parentCompany: z.string().nullable(),
    links: z.array(
      z.object({
        label: z.string(),
        url: z.string(),
        type: z.enum(["website", "timetables", "api", "wikipedia"]),
      }),
    ),
  })
  .openapi("Operator");

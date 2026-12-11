import { createRoute, z } from "@hono/zod-openapi";
import { COUNTRY_CODES } from "@repo/data/countries";
import {
  operatorBySlug,
  operators,
  type Operator,
  type OperatorCountry,
  type OperatorType,
  type ServiceType,
} from "@repo/data/operators";
import { cache } from "hono/cache";

import { CACHE_TTL } from "../constants";
import { jsonError, parseFilterList } from "../lib/http";
import {
  createApiRouter,
  csvParameter,
  errorResponse,
  jsonResponse,
  queryString,
} from "../lib/openapi";

const OPERATOR_COUNTRIES = [
  "international",
  ...COUNTRY_CODES,
] as const satisfies readonly OperatorCountry[];
const OPERATOR_TYPES = [
  "passenger",
  "freight",
  "metro",
  "light-rail",
] as const satisfies readonly OperatorType[];
const SERVICE_TYPES = [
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

function matchesOperatorQuery(operator: Operator, query: string): boolean {
  const normalizedQuery = query.toLowerCase();

  return [
    operator.slug,
    operator.name,
    operator.description,
    operator.headquarters,
    operator.parentCompany,
  ].some((value) => value?.toLowerCase().includes(normalizedQuery));
}

const operatorSchema = z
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
    parentCompany: z.string().nullish(),
    links: z.array(
      z.object({
        label: z.string(),
        url: z.string(),
        type: z.enum(["website", "timetables", "api", "wikipedia"]),
      }),
    ),
  })
  .openapi("Operator");

function filterList<T extends string>(name: string, values: readonly T[], description: string) {
  return queryString
    .transform(parseFilterList)
    .pipe(
      z.array(z.enum(values, { error: `Invalid ${name}. Must be one of: ${values.join(", ")}` })),
    )
    .openapi(csvParameter(description, values));
}

const operatorCache = cache({ cacheName: "operators-cache", cacheControl: CACHE_TTL.OPERATORS });
export const operatorsRoutes = createApiRouter()
  .openapi(
    createRoute({
      method: "get",
      path: "/",
      operationId: "listOperators",
      tags: ["Operators"],
      summary: "List train operators",
      middleware: [operatorCache],
      request: {
        query: z.object({
          q: queryString.describe("Search operator names and metadata"),
          country: filterList("country", OPERATOR_COUNTRIES, "Countries served"),
          origin: filterList("origin", OPERATOR_COUNTRIES, "Country of origin"),
          type: filterList("type", OPERATOR_TYPES, "Operator types"),
          serviceType: filterList("serviceType", SERVICE_TYPES, "Service types"),
        }),
      },
      responses: {
        200: jsonResponse(
          "Matching operators",
          z.object({ count: z.number(), operators: z.array(operatorSchema) }),
        ),
        400: errorResponse("Invalid operator filter"),
      },
    }),
    (c) => {
      const {
        country: countries,
        origin: origins,
        type: types,
        serviceType: services,
        q,
      } = c.req.valid("query");
      const query = q?.trim();
      const filtered = operators.filter((operator) => {
        if (query && !matchesOperatorQuery(operator, query)) return false;
        if (
          countries.length > 0 &&
          !countries.some((country) => operator.countries.includes(country))
        ) {
          return false;
        }
        if (origins.length > 0 && !origins.includes(operator.countries[0] as OperatorCountry)) {
          return false;
        }
        if (types.length > 0 && !types.some((type) => operator.operatorTypes.includes(type))) {
          return false;
        }
        if (services.length > 0 && !services.some((type) => operator.serviceTypes.includes(type))) {
          return false;
        }
        return true;
      });

      return c.json(
        {
          count: filtered.length,
          operators: filtered,
        },
        200,
      );
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/{slug}",
      operationId: "getOperator",
      tags: ["Operators"],
      summary: "Get an operator by slug",
      middleware: [operatorCache],
      request: { params: z.object({ slug: z.string().openapi({ example: "trenitalia" }) }) },
      responses: {
        200: jsonResponse("Operator details", operatorSchema),
        404: errorResponse("Unknown operator slug"),
      },
    }),
    (c) => {
      const operator = operatorBySlug.get(c.req.valid("param").slug);

      if (!operator) {
        return jsonError(c, "Operator not found.", 404);
      }

      return c.json(operator, 200);
    },
  );

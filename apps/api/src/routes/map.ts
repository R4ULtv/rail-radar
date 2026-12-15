import { createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { cache } from "hono/cache";

import { CACHE_TTL } from "../constants";
import { factory, type Env } from "../lib/env";
import { logRequestError } from "../lib/error-logging";
import { jsonError } from "../lib/http";
import {
  createApiRouter,
  errorResponse,
  internalError,
  queryNumber,
  queryParams,
  rateLimited,
} from "../lib/openapi";
import { rateLimit } from "../middleware/rate-limit";

const MAPBOX_STYLE = "https://api.mapbox.com/styles/v1/mapbox/dark-v11/static";
const STATION_ICON_URL = "https://www.railradar24.com/assets/maps/station-icon.png";
const MAX_DIMENSION = 1280;
// A 1×1 dark-grey lossless WebP.
const BOT_PLACEHOLDER = Uint8Array.from(
  atob("UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQj370o/+BiOh/AAA="),
  (char) => char.charCodeAt(0),
);

function buildMapboxUrl(path: string, size: string, token: string, extra = "") {
  return `${MAPBOX_STYLE}/${path}/${size}@2x.webp?attribution=false&logo=false${extra}&access_token=${token}`;
}

function mapImageResponse(res: Response) {
  return new Response(res.body, {
    headers: { "content-type": res.headers.get("content-type") ?? "image/webp" },
  });
}

const dimensionsError = "Invalid dimensions. Max 1280x1280.";
const bboxError = "Invalid bbox. Must be west,south,east,north.";
const coordinatesError = "Invalid coordinates.";
const zoomError = "Invalid zoom level.";

// Numbers are read as they always were, so existing image URLs keep working: leading digits
// count (w=960px) and zoom and dimensions drop their fraction (zoom=15.7 is 15).
const float = Number.parseFloat;
const integer = (value: string) => Number.parseInt(value, 10);

const degrees = (limit: number, error: string) =>
  z.number({ error }).min(-limit, error).max(limit, error);
const dimension = (description: string) =>
  queryNumber(
    z
      .number({ error: dimensionsError })
      .int(dimensionsError)
      .min(1, dimensionsError)
      .max(MAX_DIMENSION, dimensionsError),
    integer,
  )
    .optional()
    .describe(description);

const mapQuery = queryParams(
  z
    // Issues follow key order, and a bad size is reported before anything else.
    .object({
      w: dimension("Width in pixels. Defaults to 960 for a viewport or 1280 for a marker."),
      h: dimension("Height in pixels. Defaults to 412 for a viewport or 256 for a marker."),
      bbox: z
        .preprocess(
          (value) => (typeof value === "string" ? value.split(",").map(float) : value),
          z
            .tuple(
              [
                degrees(180, bboxError),
                degrees(90, bboxError),
                degrees(180, bboxError),
                degrees(90, bboxError),
              ],
              { error: bboxError },
            )
            .refine(([west, south, east, north]) => west < east && south < north, bboxError),
        )
        .optional()
        .openapi({
          description:
            "Viewport as west,south,east,north. Takes precedence over lat, lng and zoom.",
          minItems: 4,
          maxItems: 4,
          param: { style: "form", explode: false },
        }),
      lat: queryNumber(degrees(90, coordinatesError), float)
        .optional()
        .describe("Station latitude, required without bbox"),
      lng: queryNumber(degrees(180, coordinatesError), float)
        .optional()
        .describe("Station longitude, required without bbox"),
      zoom: queryNumber(
        z.number({ error: zoomError }).int(zoomError).min(0, zoomError).max(22, zoomError),
        integer,
      )
        .default(15)
        .describe("Zoom for a station marker"),
    })
    .superRefine(({ bbox, lat, lng }, ctx) => {
      if (!bbox && (lat === undefined || lng === undefined)) {
        ctx.addIssue({ code: "custom", message: coordinatesError });
      }
    }),
);

/** The image a valid query describes: a padded viewport, or a marker on one station. */
function resolveMap({ bbox, lat, lng, zoom, w, h }: z.output<typeof mapQuery>) {
  if (bbox) {
    return { mode: "viewport" as const, bounds: bbox, width: w ?? 960, height: h ?? 412 };
  }
  // superRefine requires lat and lng without a bbox.
  return {
    mode: "marker" as const,
    latitude: lat!,
    longitude: lng!,
    level: zoom,
    width: w ?? 1280,
    height: h ?? 256,
  };
}

/**
 * Verified crawlers get a placeholder and never reach the cache or Mapbox. Page renderers
 * such as Meta's ignore robots.txt for images and have requested every station map in turn,
 * which used most of the Mapbox allowance.
 */
const botPlaceholder = factory.createMiddleware(async (c, next) => {
  if (!c.req.raw.cf?.verifiedBotCategory) return next();
  return c.body(BOT_PLACEHOLDER, 200, {
    "Content-Type": "image/webp",
    "Cache-Control": "public, max-age=86400",
  });
});

/** Key only the rendered image. Invalid requests never populate the cache. */
function staticMapCacheKey(c: Context<Env>): string {
  const parsed = mapQuery.safeParse(c.req.query());
  if (!parsed.success) return c.req.url;
  const map = resolveMap(parsed.data);
  const params = new URLSearchParams();
  if (map.mode === "viewport") {
    params.set("bbox", map.bounds.join(","));
  } else {
    params.set("lat", String(map.latitude));
    params.set("lng", String(map.longitude));
    params.set("zoom", String(map.level));
  }
  params.set("w", String(map.width));
  params.set("h", String(map.height));
  const url = new URL(c.req.url);
  url.search = params.toString();
  return url.toString();
}

const route = createRoute({
  method: "get",
  path: "/static",
  operationId: "getStaticMap",
  tags: ["Maps"],
  summary: "Render a map of a viewport or station marker",
  description:
    "A HEAD request returns the image headers without generating an image. Verified crawlers receive a 1×1 placeholder.",
  request: { query: mapQuery },
  responses: {
    200: {
      description: "Static map image",
      content: { "image/webp": { schema: { type: "string", format: "binary" } } },
    },
    400: errorResponse("Invalid viewport, coordinates, zoom or dimensions"),
    429: rateLimited,
    500: internalError,
    502: errorResponse("Upstream map request failed"),
  },
  middleware: [
    botPlaceholder,
    rateLimit,
    cache({
      cacheName: "static-map-webp-cache",
      cacheControl: CACHE_TTL.STATIC_MAP,
      keyGenerator: staticMapCacheKey,
    }),
  ] as const,
});

export const mapRoutes = createApiRouter().openapi(route, async (c) => {
  const map = resolveMap(c.req.valid("query"));
  const size = `${map.width}x${map.height}`;
  const token = c.env.MAPBOX_TOKEN;
  let mapboxUrl: string;
  if (map.mode === "viewport") {
    mapboxUrl = buildMapboxUrl(`[${map.bounds.join(",")}]`, size, token, "&padding=40");
  } else {
    const center = `${map.longitude},${map.latitude}`;
    const marker = `url-${encodeURIComponent(STATION_ICON_URL)}(${center})`;
    mapboxUrl = buildMapboxUrl(`${marker}/${center},${map.level},0`, size, token);
  }

  if (c.req.method === "HEAD") {
    return new Response(null, {
      headers: { "Content-Type": "image/webp", "Cache-Control": CACHE_TTL.STATIC_MAP },
    });
  }

  // Cache hits skip this handler. Each upstream request uses one allowance per IP.
  const { success } = await c.env.MAP_GENERATION_RATE_LIMITER.limit({
    key: `static-map:${c.get("clientIp")}`,
  });
  if (!success) {
    return c.json(
      { error: "Too many map images requested. Please wait a minute and try again." },
      429,
      {
        "Retry-After": "60",
        "Cache-Control": "no-store",
      },
    );
  }

  const response = await fetch(mapboxUrl);
  if (!response.ok) {
    logRequestError(
      c,
      new Error("Mapbox static image request failed"),
      "Map image request failed",
      {
        status: 502,
        provider: "mapbox",
        upstreamStatus: response.status,
      },
    );
    return jsonError(c, "Failed to fetch map image.", 502);
  }

  return mapImageResponse(response);
});

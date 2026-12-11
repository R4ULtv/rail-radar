import { createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { cache } from "hono/cache";

import { CACHE_TTL } from "../constants";
import type { Env } from "../lib/env";
import { logRequestError } from "../lib/error-logging";
import { jsonError } from "../lib/http";
import {
  createApiRouter,
  errorResponse,
  queryString,
  rateLimited,
  internalError,
} from "../lib/openapi";
import { rateLimit } from "../middleware/rate-limit";

const MAPBOX_STYLE = "https://api.mapbox.com/styles/v1/mapbox/dark-v11/static";
const STATION_ICON_URL = "https://www.railradar24.com/assets/maps/station-icon.png";
const MAX_DIMENSION = 1280;

function parseDimensions(w: string | undefined, h: string | undefined, defaults: [number, number]) {
  const width = Number.parseInt(w ?? String(defaults[0]), 10);
  const height = Number.parseInt(h ?? String(defaults[1]), 10);

  return { width, height };
}

function validDimensions(width: number, height: number) {
  return width >= 1 && width <= MAX_DIMENSION && height >= 1 && height <= MAX_DIMENSION;
}

function parseBbox(value: string): [number, number, number, number] | null {
  const parts = value.split(",").map((part) => Number.parseFloat(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) {
    return null;
  }

  const [west, south, east, north] = parts as [number, number, number, number];
  if (west < -180 || west > 180 || east < -180 || east > 180) {
    return null;
  }
  if (south < -90 || south > 90 || north < -90 || north > 90) {
    return null;
  }
  if (west >= east || south >= north) {
    return null;
  }

  return [west, south, east, north];
}

function buildMapboxUrl(path: string, size: string, token: string, extra = "") {
  return `${MAPBOX_STYLE}/${path}/${size}@2x.webp?attribution=false&logo=false${extra}&access_token=${token}`;
}

function mapImageResponse(res: Response) {
  return new Response(res.body, {
    headers: { "content-type": res.headers.get("content-type") ?? "image/webp" },
  });
}

const mapQuery = z
  .object({
    bbox: queryString.openapi({
      type: "array",
      items: { type: "number" },
      minItems: 4,
      maxItems: 4,
      param: { style: "form", explode: false },
      description: "Viewport as west,south,east,north. Takes precedence over lat, lng and zoom.",
    }),
    lat: queryString.openapi({
      type: "number",
      minimum: -90,
      maximum: 90,
      description: "Station latitude, required without bbox",
    }),
    lng: queryString.openapi({
      type: "number",
      minimum: -180,
      maximum: 180,
      description: "Station longitude, required without bbox",
    }),
    zoom: queryString.openapi({
      type: "integer",
      minimum: 0,
      maximum: 22,
      default: 15,
      description: "Zoom for a station marker",
    }),
    w: queryString.openapi({
      type: "integer",
      minimum: 1,
      maximum: MAX_DIMENSION,
      description: "Width in pixels. Defaults to 960 for a viewport or 1280 for a marker.",
    }),
    h: queryString.openapi({
      type: "integer",
      minimum: 1,
      maximum: MAX_DIMENSION,
      description: "Height in pixels. Defaults to 412 for a viewport or 256 for a marker.",
    }),
  })
  .transform(({ bbox, lat, lng, zoom, w, h }, ctx) => {
    const { width, height } = parseDimensions(w, h, bbox ? [960, 412] : [1280, 256]);
    if (!validDimensions(width, height)) {
      ctx.addIssue({ code: "custom", message: "Invalid dimensions. Max 1280x1280." });
      return z.NEVER;
    }
    if (bbox) {
      const bounds = parseBbox(bbox);
      if (!bounds) {
        ctx.addIssue({ code: "custom", message: "Invalid bbox. Must be west,south,east,north." });
        return z.NEVER;
      }
      return { mode: "viewport" as const, bounds, width, height };
    }
    const latitude = Number.parseFloat(lat ?? "");
    const longitude = Number.parseFloat(lng ?? "");
    const level = Number.parseInt(zoom ?? "15", 10);
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    ) {
      ctx.addIssue({ code: "custom", message: "Invalid coordinates." });
      return z.NEVER;
    }
    if (Number.isNaN(level) || level < 0 || level > 22) {
      ctx.addIssue({ code: "custom", message: "Invalid zoom level." });
      return z.NEVER;
    }
    return { mode: "marker" as const, latitude, longitude, level, width, height };
  });

/** Key only the rendered image. Invalid requests never populate the cache. */
function staticMapCacheKey(c: Context<Env>): string {
  const parsed = mapQuery.safeParse(c.req.query());
  if (!parsed.success) return c.req.url;
  const map = parsed.data;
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
    rateLimit,
    cache({
      cacheName: "static-map-webp-cache",
      cacheControl: CACHE_TTL.STATIC_MAP,
      keyGenerator: staticMapCacheKey,
    }),
  ] as const,
});

export const mapRoutes = createApiRouter().openapi(route, async (c) => {
  const map = c.req.valid("query");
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

// Hono dispatches HEAD to GET. The handler serves headers without generating a map.
mapRoutes.openAPIRegistry.registerPath({
  method: "head",
  path: route.path,
  operationId: "getStaticMapHeaders",
  tags: route.tags,
  summary: "Get map headers without generating an image",
  request: route.request,
  responses: {
    200: { description: "WebP image headers" },
    400: { description: "Invalid map parameters" },
    429: { description: "Request limit exceeded", headers: rateLimited.headers },
  },
});

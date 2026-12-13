import { createRoute, z } from "@hono/zod-openapi";
import { COUNTRY_CODES } from "@repo/data/countries";

import { createApiRouter } from "../lib/openapi";

const countries = COUNTRY_CODES.join("|");

const API_ENDPOINTS = {
  "GET /": "API structure and documentation",
  "GET /openapi.json": "OpenAPI specification for the Rail Radar API",
  "GET /robots.txt": "Crawler policy",
  "GET /status/summary": "Current health of train data providers",
  "GET /status/latency": "Daily provider latency and health",
  "GET /stations/nearest": "Find a nearby live rail station (required: ?lat=...&lng=...)",
  "GET /operators":
    "List train operators (optional: ?q=search&country=it|international&origin=international&type=passenger&serviceType=high-speed)",
  "GET /operators/:slug": "Get a train operator by slug",
  "GET /lines":
    "List metro and light rail lines with ordered routes, without track (optional: ?id=it-milano-m1,it-milano-m2&q=search&country=it|ch|...&type=metro|light&operator=atm-milano&include=stops)",
  "GET /lines.geojson":
    "Get the same filtered lines as a GeoJSON FeatureCollection with full track, or null geometry when unmapped (same filters as /lines)",
  "GET /map/static":
    "Get a static map image (optional: ?bbox=west,south,east,north&w=960&h=412 or ?lat=...&lng=...&zoom=...)",
  "GET /stations/search": "Search stations by plain text or exact station ID (optional: ?q=roma)",
  "GET /stations.geojson": `Get stations as GeoJSON (optional: ?type=rail|metro|light|freight&country=${countries})`,
  "GET /stations/:id/lines":
    "List the lines serving a station, for rail, metro and light stations (same filters as /lines)",
  "GET /stations/:id/lines.geojson":
    "Get a station's serving lines as GeoJSON with each line's full track (same filters as /lines)",
  "GET /stations/trending":
    "Get trending stations ranked by unique visitors (optional: ?period=hour|day|week|month, default: day)",
  "GET /stations/trending/:country": `Get trending stations by country ranked by unique visitors (${countries}, optional: ?period=hour|day|week|month)`,
  "GET /stations/:id/stats":
    "Get station visit stats (optional: ?period=hour|day|week|month, default: day)",
  "GET /stations/:id": "Get station info with trains (optional: ?type=arrivals|departures)",
  "GET /analytics/overview": "Get global analytics overview",
} as const;

const textResponse = {
  description: "Plain text",
  content: { "text/plain": { schema: z.string() } },
};

export const rootRoutes = createApiRouter()
  .openapi(
    createRoute({
      method: "get",
      path: "/",
      operationId: "getApiDirectory",
      tags: ["API"],
      summary: "Read the API endpoint directory",
      responses: { 200: textResponse },
    }),
    (c) => {
      return c.text(
        [
          "Rail Radar API",
          "Version: 1.0.0",
          "",
          "The APIs are free to use. If you're planning to use them in your project,",
          "I'd appreciate it if you got in touch at contact@railradar24.com.",
          "",
          "The underlying data providers have rate limits. By coordinating your usage,",
          "we can find a setup that works smoothly for your project and keeps the",
          "service reliable for everyone.",
          "",
          "If you haven't been in touch, I may block requests that look like spam or",
          "show usage significantly above normal patterns, to protect provider limits",
          "and keep the service available for everyone.",
          "",
          "Endpoints:",
          ...Object.entries(API_ENDPOINTS).map(([endpoint, description]) => {
            return `${endpoint}\n  ${description}`;
          }),
          "",
        ].join("\n"),
      );
    },
  )
  .openapi(
    createRoute({
      method: "get",
      path: "/robots.txt",
      operationId: "getRobots",
      tags: ["API"],
      summary: "Read the crawler policy",
      responses: { 200: textResponse },
    }),
    (c) => {
      return c.text("User-agent: *\nDisallow: /");
    },
  );

import { OpenAPIHono } from "@hono/zod-openapi";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { CACHE_TTL } from "./constants";
import type { Bindings, Env } from "./lib/env";
import { logRequestError } from "./lib/error-logging";
import { jsonError } from "./lib/http";
import { runProviderProbes } from "./provider-probes";
import { analyticsRoutes } from "./routes/analytics";
import { linesGeoJsonRoutes, linesRoutes, stationLinesRoutes } from "./routes/lines";
import { mapRoutes } from "./routes/map";
import { operatorsRoutes } from "./routes/operators";
import { rootRoutes } from "./routes/root";
import { stationStatsRoutes } from "./routes/station-stats";
import { stationsGeoJsonRoutes } from "./routes/stations-geojson";
import { stationsRoutes } from "./routes/stations";
import { statusRoutes } from "./routes/status";

const CORS_ORIGINS = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:3002",
  "http://127.0.0.1:3002",
  "https://status.railradar24.com",
  "https://www.railradar24.com",
  "https://preview.railradar24.com",
];

export function createApp() {
  const app = new OpenAPIHono<Env>();
  let openApiJson: string | undefined;

  app.onError((err, c) => {
    logRequestError(c, err, "Unhandled API error", { status: 500 });

    return jsonError(c, "Internal server error", 500);
  });

  app.notFound((c) => {
    return jsonError(c, "Not found", 404);
  });

  app.use("*", async (c, next) => {
    c.set("requestId", c.req.header("cf-ray") ?? crypto.randomUUID());
    c.set("requestStartedAt", performance.now());
    await next();
  });
  app.use("*", secureHeaders({ crossOriginResourcePolicy: "cross-origin" }));
  // A cached response keeps the CORS origin of the request that stored it. The cors middleware
  // overwrites it for allowed origins, so drop it for every other request.
  app.use("*", async (c, next) => {
    await next();
    if (!CORS_ORIGINS.includes(c.req.header("Origin") ?? "")) {
      c.res.headers.delete("Access-Control-Allow-Origin");
    }
  });
  app.use("*", cors({ exposeHeaders: ["Retry-After", "X-Request-Id"], origin: CORS_ORIGINS }));

  // The spec describes its own route alongside the API operations.
  app.openAPIRegistry.registerPath({
    method: "get",
    path: "/openapi.json",
    operationId: "getOpenApiDocument",
    tags: ["API"],
    summary: "Download the OpenAPI specification",
    responses: {
      200: {
        description: "OpenAPI 3.1 document",
        content: {
          "application/json": {
            schema: { type: "object" },
          },
        },
      },
    },
  });

  app.get("/openapi.json", (c) => {
    // The document only changes on deploy, so build it once per isolate.
    openApiJson ??= JSON.stringify(
      app.getOpenAPI31Document({
        openapi: "3.1.0",
        info: {
          title: "Rail Radar API",
          version: "1.0.0",
          description:
            "European railway stations, live train boards, lines, operators and provider statistics.",
        },
      }),
    );
    return c.body(openApiJson, 200, {
      "Content-Type": "application/json",
      "Cache-Control": CACHE_TTL.OPENAPI,
    });
  });

  return app
    .route("/", rootRoutes)
    .route("/operators", operatorsRoutes)
    .route("/lines", linesRoutes)
    .route("/lines.geojson", linesGeoJsonRoutes)
    .route("/map", mapRoutes)
    .route("/stations.geojson", stationsGeoJsonRoutes)
    .route("/stations", stationsRoutes)
    .route("/stations", stationStatsRoutes)
    .route("/stations", stationLinesRoutes)
    .route("/analytics", analyticsRoutes)
    .route("/status", statusRoutes);
}

export const app = createApp();

export { CzechEgress } from "./czech-egress";

export type AppType = typeof app;

export default {
  fetch: app.fetch,
  scheduled(_controller, env, ctx) {
    ctx.waitUntil(runProviderProbes(env));
  },
} satisfies ExportedHandler<Bindings>;

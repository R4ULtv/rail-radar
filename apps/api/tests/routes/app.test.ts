import { describe, expect, it } from "vitest";

import { CACHE_TTL } from "../../src/constants";
import { app } from "../../src/index";
import { request } from "../helpers/app";

describe("GET /", () => {
  it("describes the API as plain text", async () => {
    const { response } = await request("/");

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toMatch(/^text\/plain/);
    const body = await response.text();
    expect(body).toContain("Rail Radar API");
    expect(body).toContain("GET /stations/:id\n  Get station info with trains");
    expect(body).toContain("contact@railradar24.com");
  });
});

describe("GET /openapi.json", () => {
  it("documents every mounted operation with a unique ID", async () => {
    const { response } = await request("/openapi.json");
    const { paths } = await response.json<{
      paths: Record<string, Record<string, { operationId: string }>>;
    }>();
    const mounted = new Set(
      app.routes
        .filter((route) => route.method !== "ALL")
        .map((route) => `${route.method} ${route.path.replace(/:([^/]+)/g, "{$1}")}`),
    );
    const documented = Object.entries(paths).flatMap(([path, item]) =>
      Object.entries(item).map(([method, op]) => ({
        route: `${method.toUpperCase()} ${path}`,
        id: op.operationId,
      })),
    );
    expect(new Set(documented.map((op) => op.route))).toEqual(mounted);
    for (const op of documented) expect(op.id).toBeTruthy();
    expect(new Set(documented.map((op) => op.id)).size).toBe(documented.length);
  });

  it("describes wire formats for text, images, GeoJSON and comma-separated lists", async () => {
    const { response } = await request("/openapi.json");
    const { paths } = await response.json<{ paths: Record<string, unknown> }>();
    for (const [path, mediaType] of Object.entries({
      "/": "text/plain",
      "/robots.txt": "text/plain",
      "/map/static": "image/webp",
      "/stations.geojson": "application/geo+json",
      "/lines.geojson": "application/geo+json",
      "/stations/{id}/lines.geojson": "application/geo+json",
    })) {
      expect(paths[path]).toMatchObject({
        get: { responses: { 200: { content: { [mediaType]: expect.any(Object) } } } },
      });
    }

    for (const path of [
      "/operators",
      "/lines",
      "/lines.geojson",
      "/stations/{id}/lines",
      "/stations/{id}/lines.geojson",
    ]) {
      expect(paths[path]).toMatchObject({
        get: {
          parameters: expect.arrayContaining([
            expect.objectContaining({
              name: "country",
              in: "query",
              style: "form",
              explode: false,
              schema: expect.objectContaining({ type: "array" }),
            }),
          ]),
        },
      });
    }
  });

  it("publishes the station stats contract at its mounted path", async () => {
    const { response } = await request("/openapi.json");

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/json");
    expect(response.headers.get("Cache-Control")).toBe(CACHE_TTL.OPENAPI);
    expect(await response.json()).toMatchObject({
      openapi: "3.1.0",
      paths: {
        "/stations/{id}/stats": {
          get: {
            parameters: expect.arrayContaining([
              expect.objectContaining({ name: "id", in: "path", required: true }),
              expect.objectContaining({
                name: "period",
                in: "query",
                required: false,
                schema: expect.objectContaining({
                  default: "day",
                  enum: ["hour", "day", "week", "month"],
                }),
              }),
            ]),
            responses: {
              200: {
                content: {
                  "application/json": { schema: { $ref: "#/components/schemas/StationStats" } },
                },
              },
              400: expect.any(Object),
              404: expect.any(Object),
              429: { headers: { "Retry-After": expect.any(Object) } },
              500: expect.any(Object),
            },
          },
        },
      },
    });
  });
});

describe("GET /robots.txt", () => {
  it("disallows all crawlers", async () => {
    const { response } = await request("/robots.txt");

    expect(await response.text()).toBe("User-agent: *\nDisallow: /");
  });
});

describe("unknown routes", () => {
  it("return a JSON 404", async () => {
    const { response } = await request("/nope");

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not found" });
  });
});

describe("global middleware", () => {
  it("sets secure headers while allowing cross-origin embedding of resources", async () => {
    const { response } = await request("/");

    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Cross-Origin-Resource-Policy")).toBe("cross-origin");
  });

  it.each([
    "https://www.railradar24.com",
    "https://preview.railradar24.com",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ])("allows CORS from %s", async (origin) => {
    const { response } = await request("/", { headers: { Origin: origin } });

    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect(response.headers.get("Access-Control-Expose-Headers")).toBe("Retry-After,X-Request-Id");
  });

  it("does not allow CORS from other origins", async () => {
    const { response } = await request("/", { headers: { Origin: "https://evil.example" } });

    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("answers CORS for the current origin when the response comes from cache", async () => {
    const corsFor = async (origin?: string) => {
      const { response } = await request("/operators", {
        headers: origin ? { Origin: origin } : {},
      });
      return {
        allowOrigin: response.headers.get("Access-Control-Allow-Origin"),
        vary: response.headers.get("Vary"),
      };
    };

    // The first request stores the response; the others are served from the cache.
    expect(await corsFor("https://www.railradar24.com")).toEqual({
      allowOrigin: "https://www.railradar24.com",
      vary: "Origin",
    });
    expect(await corsFor("https://preview.railradar24.com")).toEqual({
      allowOrigin: "https://preview.railradar24.com",
      vary: "Origin",
    });
    expect(await corsFor("https://evil.example")).toEqual({ allowOrigin: null, vary: "Origin" });
    expect(await corsFor()).toEqual({ allowOrigin: null, vary: "Origin" });
  });

  it("answers CORS preflight requests", async () => {
    const { response } = await request("/stations/search", {
      method: "OPTIONS",
      headers: {
        Origin: "https://www.railradar24.com",
        "Access-Control-Request-Method": "GET",
      },
    });

    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://www.railradar24.com");
  });
});

import { z } from "@hono/zod-openapi";
import { PROVIDER_IDS } from "@repo/data/providers";
import { country } from "./stations";

const provider = z.object({ id: z.enum(PROVIDER_IDS), name: z.string(), country });
const health = z.enum(["operational", "degraded", "outage", "unknown"]);
const observations = z.object({
  requests: z.number(),
  successes: z.number(),
  errors: z.number(),
  timeouts: z.number(),
  samples: z.number(),
  syntheticRequests: z.number(),
  syntheticSuccesses: z.number(),
  successRate: z.number().nullable(),
  status: health,
});
const report = z.object({
  generatedAt: z.iso.datetime(),
  source: z.literal("live"),
  policy: z.object({
    minSamples: z.number(),
    degradedFailureRate: z.number(),
    outageFailureRate: z.number(),
  }),
});
const window = z.object({ from: z.iso.datetime(), to: z.iso.datetime() });
export const statusSummary = report
  .extend({
    scope: z.literal("provider-fetches"),
    window: window.extend({ minutes: z.number() }),
    overall: health,
    counts: z.object({
      operational: z.number(),
      degraded: z.number(),
      outage: z.number(),
      unknown: z.number(),
    }),
    providers: z.array(
      provider.extend({
        ...observations.shape,
        windowMinutes: z.number(),
        lastSeen: z.iso.datetime().nullable(),
      }),
    ),
  })
  .openapi("StatusSummary");

export const statusLatency = report
  .extend({
    timezone: z.literal("UTC"),
    unit: z.literal("ms"),
    window: window.extend({ days: z.number() }),
    providers: z.array(
      provider.extend({
        days: z.array(
          observations.extend({
            date: z.iso.date(),
            partial: z.boolean(),
            latency: z.object({
              p50: z.number().nullable(),
              p90: z.number().nullable(),
              p99: z.number().nullable(),
            }),
            latencySamples: z.number(),
            latencyRequests: z.number(),
          }),
        ),
      }),
    ),
  })
  .openapi("StatusLatency");

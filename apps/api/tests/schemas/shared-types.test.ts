import { describe, expectTypeOf, it } from "vitest";

import type { z } from "@hono/zod-openapi";
import type { Line, Operator, Station, StationProperties, Train } from "@repo/data/types";

import { line } from "../../src/schemas/lines";
import { operatorSchema } from "../../src/schemas/operators";
import { station, stationProperties, trainBoard } from "../../src/schemas/stations";

// @repo/data owns these types for every app. The API's response schemas must describe exactly
// the same shapes, so a change on either side fails `pnpm check-types` until both agree.
describe("response schemas match the shared @repo/data types", () => {
  it("Station", () => {
    expectTypeOf<z.output<typeof station>>().toEqualTypeOf<Station>();
    expectTypeOf<z.output<typeof stationProperties>>().toEqualTypeOf<StationProperties>();
  });

  it("Train", () => {
    expectTypeOf<z.output<typeof trainBoard>["trains"][number]>().toEqualTypeOf<Train>();
  });

  it("Operator", () => {
    expectTypeOf<z.output<typeof operatorSchema>>().toEqualTypeOf<Operator>();
  });

  it("Line", () => {
    expectTypeOf<z.output<typeof line>>().toEqualTypeOf<Line>();
  });
});

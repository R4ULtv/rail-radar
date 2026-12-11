import { describe, expect, it } from "vitest";

import { parseFilterList } from "../../src/lib/http";

describe("parseFilterList", () => {
  it("splits, trims, lowercases and drops empty values", () => {
    expect(parseFilterList(" IT, ch ,,DE ")).toEqual(["it", "ch", "de"]);
  });

  it("returns an empty list for missing input", () => {
    expect(parseFilterList(undefined)).toEqual([]);
    expect(parseFilterList("")).toEqual([]);
  });
});

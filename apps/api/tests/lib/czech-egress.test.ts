import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

import type { CzechEgress } from "../../src/czech-egress";
import { mockFetch, textResponse, type FetchMock } from "../helpers";

const BOARD_URL = "https://www.spravazeleznic.cz/cestujici/infotabule?station=5457076";
const egress = () =>
  (
    exports as unknown as { CzechEgress: DurableObjectNamespace<CzechEgress> }
  ).CzechEgress.getByName(crypto.randomUUID());

let fetchMock: FetchMock;
beforeEach(() => {
  fetchMock = mockFetch();
});

describe("CzechEgress", () => {
  it("forwards an Infotabule request with its headers", async () => {
    // Responses are created inside the object, which cannot read the test's I/O objects.
    fetchMock.on("spravazeleznic.cz", () => textResponse("board"));
    const body = await runInDurableObject(egress(), async (instance) => {
      const response = await instance.fetch(
        new Request(BOARD_URL, { headers: { "User-Agent": "RailRadar/1.0" } }),
      );
      return response.text();
    });
    expect(body).toBe("board");
    expect(fetchMock.requests).toHaveLength(1);
    expect(fetchMock.requests[0]?.url).toBe(BOARD_URL);
    expect(fetchMock.requests[0]?.headers.get("User-Agent")).toBe("RailRadar/1.0");
  });

  it("refuses to proxy any other origin", async () => {
    const status = await runInDurableObject(egress(), async (instance) => {
      const response = await instance.fetch(new Request("https://example.com/"));
      return response.status;
    });
    expect(status).toBe(403);
    expect(fetchMock.requests).toHaveLength(0);
  });
});

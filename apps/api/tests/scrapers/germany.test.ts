import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { scrapeGermanTrains } from "../../src/scrapers/germany";
import { freezeTime, jsonResponse, mockFetch, textResponse, type FetchMock } from "../helpers";

const NOW = "2026-03-10T09:00:12.000Z"; // 10:00 in Berlin (CET)
const ENV = { DB_CLIENT_ID: "client-id", DB_API_KEY: "api-key" };
const STATION = "DE00105";
const BASE = "https://apis.deutschebahn.com/db-api-marketplace/apis/open-boards/v1";

const stopPlace = (evaNumber: string, name: string) => ({
  evaNumber,
  localizedNames: [{ language: "deu", name }],
});

const stopPlaces = [
  stopPlace("8000105", "Frankfurt(Main)Hbf"),
  stopPlace("8000096", "Flughafen Fernbf"),
  stopPlace("8002549", "Hanau Hbf"),
  stopPlace("8000068", "Mannheim Hbf"),
];

function departure(number = 591) {
  return {
    departureId: "8000105_D_1",
    evaNumber: "8000105",
    journeyId: `journey-${number}`,
    journeyInfo: { origin: { evaNumber: "8000105" }, destination: { evaNumber: "8000068" } },
    time: "2026-03-10T10:04:00+01:00",
    timeSchedule: "2026-03-10T09:50:00+01:00",
    timeType: "PREVIEW",
    platform: { name: "10" },
    platformSchedule: { name: "7" },
    transport: { category: "ICE", type: "HIGH_SPEED_TRAIN", journeyNumber: number },
  };
}

function arrival(journeyId: string, origin: string) {
  const { departureId, ...row } = departure(591);
  return {
    ...row,
    arrivalId: departureId.replace("_D_", "_A_"),
    journeyId,
    journeyInfo: {
      origin: { evaNumber: origin },
      destination: { evaNumber: "8000105" },
    },
  };
}

describe("scrapeGermanTrains", () => {
  let upstream: FetchMock;

  beforeEach(() => {
    freezeTime(NOW);
    upstream = mockFetch();
  });
  afterEach(() => vi.useRealTimers());

  it("posts one scoped departures request and maps scheduled and live fields", async () => {
    const delayed = {
      ...departure(),
      transport: {
        ...departure().transport,
        direction: { stopPlaces: [{ evaNumber: "8002549" }, { evaNumber: "8000068" }] },
      },
      messages: [10, 11, 10, 99],
    };
    const cancelled = {
      ...departure(512),
      time: "2026-03-10T10:40:00+01:00",
      timeSchedule: "2026-03-10T10:10:00+01:00",
      platform: undefined,
      cancelled: true,
      transport: {
        ...departure(512).transport,
        category: "FLX",
        direction: { texts: ["Köln Hbf"] },
      },
    };
    upstream.on(
      "/departures",
      jsonResponse({
        departures: [cancelled, delayed, delayed],
        stopPlaces,
        disruptionCommunications: [9],
        messages: {
          disruptions: [{ messageID: 9, descriptions: [{ text: "Bauarbeiten am Bahnhof" }] }],
          risCauseCodes: [{ messageID: 10, descriptions: [{ text: "Signalstörung" }] }],
          notes: [
            {
              messageID: 11,
              descriptions: [{ text: "Anderes Fahrzeug.", textShort: "Ersatzzug" }],
            },
          ],
          attributes: [{ messageID: 99, descriptions: [{ text: "WLAN" }] }],
        },
      }),
    );

    const result = await scrapeGermanTrains(STATION, "departures", ENV);
    expect(upstream.requests).toHaveLength(1);
    const request = upstream.requests[0]!;
    expect(request).toMatchObject({ url: `${BASE}/departures`, method: "POST" });
    expect(request.headers.get("DB-Client-ID")).toBe("client-id");
    expect(request.headers.get("DB-Api-Key")).toBe("api-key");
    expect(request.headers.get("Accept")).toBe("application/json");
    expect(request.headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(request.body!)).toMatchObject({
      stopPlaceOrStation: { evaNumbers: ["8000105"], boardConfigurations: ["NONE"] },
      timeWindow: {
        timeStart: "2026-03-10T08:55:00.000Z",
        timeEnd: "2026-03-10T11:00:30.000Z",
      },
      languages: ["deu"],
    });
    expect(result.info).toBe("Bauarbeiten am Bahnhof");
    expect(result.trains).toEqual([
      {
        brand: "DB",
        category: "ICE",
        trainNumber: "591",
        scheduledTime: "09:50",
        delay: 14,
        platform: "10",
        status: "departing",
        destination: "Hanau Hbf / Mannheim Hbf",
        info: "Signalstörung; Ersatzzug",
      },
      {
        brand: "FlixTrain",
        category: "FLX",
        trainNumber: "512",
        scheduledTime: "10:10",
        delay: null,
        platform: "7",
        status: "cancelled",
        destination: "Köln Hbf",
        info: null,
      },
    ]);
  });

  it("requests Berlin's through platforms and combines matching arrivals by origin", async () => {
    const adjusted = arrival("journey-a", "8002549");
    upstream.on(
      "/arrivals",
      jsonResponse({
        arrivals: [
          {
            ...adjusted,
            journeyInfo: { ...adjusted.journeyInfo, differingOrigin: { evaNumber: "8000096" } },
          },
          arrival("journey-b", "8000068"),
        ],
        stopPlaces,
      }),
    );

    const result = await scrapeGermanTrains("DE11160", "arrivals", ENV);
    expect(upstream.requests).toHaveLength(1);
    expect(upstream.requests[0]?.url).toBe(`${BASE}/arrivals`);
    expect(JSON.parse(upstream.requests[0]!.body!).stopPlaceOrStation.evaNumbers).toEqual([
      "8098160",
    ]);
    expect(result.trains).toHaveLength(1);
    expect(result.trains[0]).toMatchObject({
      origin: "Flughafen Fernbf / Mannheim Hbf",
      trainNumber: "591",
      status: "incoming",
    });
  });

  it("filters expired trains, withdrawn extra stops, closed boarding, and replacement buses", async () => {
    upstream.on(
      "/departures",
      jsonResponse({
        departures: [
          { ...departure(1), time: "2026-03-10T09:54:00+01:00" },
          { ...departure(2), cancelled: true, additional: true },
          { ...departure(3), noPassengerChange: true },
          {
            ...departure(4),
            transport: { ...departure(4).transport, replacementTransport: { realType: "BUS" } },
          },
          ...Array.from({ length: 26 }, (_, index) => departure(10 + index)),
        ],
        stopPlaces,
      }),
    );

    const { trains } = await scrapeGermanTrains(STATION, "departures", ENV);
    expect(trains.map((train) => train.trainNumber)).toEqual(
      Array.from({ length: 24 }, (_, index) => String(10 + index)),
    );
    expect(trains[0]?.destination).toBe("Mannheim Hbf");
  });

  it("computes actual delays across Berlin's repeated hour using the supplied offsets", async () => {
    freezeTime("2026-10-25T01:10:00.000Z");
    upstream.on(
      "/departures",
      jsonResponse({
        departures: [
          {
            ...departure(),
            timeSchedule: "2026-10-25T02:50:00+02:00",
            time: "2026-10-25T02:12:00+01:00",
          },
        ],
        stopPlaces,
      }),
    );

    const { trains } = await scrapeGermanTrains(STATION, "departures", ENV);
    expect(trains[0]).toMatchObject({ scheduledTime: "02:50", delay: 22, status: "departing" });
  });

  it("reuses a board within the time bucket and isolates directions and credentials", async () => {
    upstream.on("/departures", jsonResponse({ departures: [], stopPlaces: [] }));
    upstream.on("/arrivals", jsonResponse({ arrivals: [], stopPlaces: [] }));
    expect(await scrapeGermanTrains(STATION, "departures", ENV)).toMatchObject({
      trains: [],
      info: null,
    });
    await scrapeGermanTrains(STATION, "departures", ENV);
    expect(upstream.requests).toHaveLength(1);

    await scrapeGermanTrains(STATION, "arrivals", ENV);
    await scrapeGermanTrains(STATION, "departures", { ...ENV, DB_API_KEY: "other-key" });
    freezeTime("2026-03-10T09:00:31.000Z");
    await scrapeGermanTrains(STATION, "departures", ENV);
    expect(upstream.requests.map((request) => request.url)).toEqual([
      `${BASE}/departures`,
      `${BASE}/arrivals`,
      `${BASE}/departures`,
      `${BASE}/departures`,
    ]);
  });

  it("returns 404 when OpenBoards does not recognize the EVA and retries on the next request", async () => {
    upstream.on("/arrivals", jsonResponse({ messages: {}, meta: {} }));
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(scrapeGermanTrains("DE99999", "arrivals", ENV)).rejects.toMatchObject({
        statusCode: 404,
        message: "This station is not supported by DB OpenBoards.",
      });
    }
    expect(upstream.requests).toHaveLength(2);
  });

  it("does not cache malformed board responses", async () => {
    upstream.once(
      "/departures",
      jsonResponse({ departures: [{ error: "invalid row" }], stopPlaces }),
    );
    upstream.on("/departures", jsonResponse({ departures: [], stopPlaces: [] }));
    await expect(scrapeGermanTrains(STATION, "departures", ENV)).rejects.toMatchObject({
      statusCode: 502,
      message: "Invalid response from DB OpenBoards.",
    });
    await expect(scrapeGermanTrains(STATION, "departures", ENV)).resolves.toMatchObject({
      trains: [],
    });
    expect(upstream.requests).toHaveLength(2);
  });

  it.each([
    [401, 503],
    [403, 503],
    [404, 404],
    [429, 503],
    [500, 502],
    [504, 504],
  ])("maps upstream HTTP %i to %i", async (upstreamStatus, statusCode) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    upstream.on("/departures", textResponse("", { status: upstreamStatus }));
    await expect(scrapeGermanTrains(STATION, "departures", ENV)).rejects.toMatchObject({
      statusCode,
      upstream: { host: "apis.deutschebahn.com", status: upstreamStatus },
    });
  });

  it("rejects missing credentials and unverified station IDs without requesting DB", async () => {
    await expect(scrapeGermanTrains(STATION)).rejects.toMatchObject({ statusCode: 500 });
    await expect(scrapeGermanTrains("DE105", "departures", ENV)).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(upstream.requests).toHaveLength(0);
  });
});

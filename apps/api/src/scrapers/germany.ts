import type { Train } from "@repo/data";

import {
  STATUS_WINDOW_MS,
  ScraperError,
  dedupeSortLimit,
  formatTime,
  resolveBrand,
  statusFromWindow,
  type ScrapeResult,
  type ScraperUpstream,
} from "./core";
import { fetchJsonWithTimeout } from "./fetch";

const DB_BASE_URL = "https://apis.deutschebahn.com/db-api-marketplace/apis/open-boards/v1";
const TRAIN_LIMIT = 24;
const BOARD_WINDOW_MS = 2 * 60 * 60 * 1000;
const CACHE_TTL_SECONDS = 30;
const CACHE_BUCKET_MS = CACHE_TTL_SECONDS * 1000;
// Berlin's public ID denotes the station group. Keep its board on the through platforms.
const EVA_OVERRIDES: Record<string, string> = { DE11160: "8098160" };
const NON_RAIL_TYPES = new Set(["BUS", "FERRY", "FLIGHT", "SHUTTLE", "SUBWAY", "TRAM"]);

type BoardType = "arrivals" | "departures";

interface StopRef {
  evaNumber: string;
}

interface BoardMessage {
  messageID: number;
  descriptions: { text: string; textShort?: string }[];
}

interface BoardEvent {
  arrivalId?: string;
  departureId?: string;
  journeyId: string;
  cancelled?: boolean;
  additional?: boolean;
  noPassengerChange?: boolean;
  time: string;
  timeSchedule: string;
  platform?: { name: string };
  platformSchedule?: { name: string };
  journeyInfo: {
    origin: StopRef;
    differingOrigin?: StopRef;
    destination: StopRef;
    differingDestination?: StopRef;
    journeyCancelled?: boolean;
  };
  transport: {
    category: string;
    journeyNumber: number;
    type: string;
    direction?: { texts?: string[]; stopPlaces?: StopRef[] };
    replacementTransport?: { realType: string };
  };
  messages?: number[];
}

interface BoardResponse {
  arrivals?: BoardEvent[];
  departures?: BoardEvent[];
  meta?: { consideredStopPlaces?: string[] };
  stopPlaces?: (StopRef & { localizedNames: { name: string }[] })[];
  disruptionCommunications?: number[];
  messages?: {
    disruptions?: BoardMessage[];
    notes?: BoardMessage[];
    risCauseCodes?: BoardMessage[];
    risQualityDeviations?: BoardMessage[];
  };
}

interface BoardEntry {
  train: Train;
  time: number;
  id: string;
}

const BRAND_BY_CATEGORY: Record<string, string> = {
  FLX: "FlixTrain",
  ARV: "Arriva",
  BRB: "Transdev",
  HLB: "HLB",
  OE: "ODEG",
  STN: "STB",
  VIA: "Vias",
  WB: "WestfalenBahn",
  VLX: "Vogtlandbahn",
  RJX: "OBB",
  RJ: "OBB",
  NJ: "OBB",
};

function toBoard(
  data: unknown,
  type: BoardType,
  eva: string,
  now: number,
): Pick<ScrapeResult, "trains" | "info"> | null {
  const board = data as BoardResponse | null;
  let events = board?.[type];
  // DB omits the event and stop-place arrays on empty boards. The metadata
  // distinguishes a known station with no trains from an EVA DB did not find.
  if (
    events === undefined &&
    board?.meta &&
    board.messages &&
    board.arrivals === undefined &&
    board.departures === undefined
  ) {
    if (!board.meta.consideredStopPlaces?.includes(eva)) return null;
    events = [];
  }
  const stopPlaces = board?.stopPlaces ?? [];
  if (
    !board ||
    !Array.isArray(events) ||
    !Array.isArray(stopPlaces) ||
    (events.length > 0 && !board.stopPlaces)
  ) {
    throw new Error("OpenBoards response is missing its board or stop places.");
  }

  const names = new Map(
    stopPlaces.map((stop) => [stop.evaNumber, stop.localizedNames[0]?.name.trim()]),
  );
  const nameOf = (ref: StopRef | undefined) => (ref ? names.get(ref.evaNumber) : undefined);
  // The response also includes service attributes such as Wi-Fi. Keep the board
  // notices focused on disruptions, delay reasons, and passenger notices.
  const messages = new Map<number, string>();
  for (const group of [
    board.messages?.disruptions,
    board.messages?.notes,
    board.messages?.risCauseCodes,
    board.messages?.risQualityDeviations,
  ]) {
    for (const message of group ?? []) {
      const description = message.descriptions[0];
      const text = description?.textShort?.trim() || description?.text.trim();
      if (text) messages.set(message.messageID, text);
    }
  }
  const messageText = (ids: number[] = []) =>
    [...new Set(ids.map((id) => messages.get(id)).filter(Boolean))].join("; ") || null;

  const entries: BoardEntry[] = [];
  for (const event of events) {
    const eventId = type === "arrivals" ? event.arrivalId : event.departureId;
    const { journeyInfo, transport } = event;
    const scheduled = Date.parse(event.timeSchedule);
    const actual = Date.parse(event.time);
    if (
      !eventId ||
      !event.journeyId ||
      !journeyInfo ||
      !transport ||
      !Number.isFinite(scheduled) ||
      !Number.isFinite(actual) ||
      !Number.isInteger(transport.journeyNumber)
    ) {
      throw new Error("OpenBoards response contains an invalid board entry.");
    }

    if (event.noPassengerChange || (event.cancelled && event.additional)) continue;
    if (NON_RAIL_TYPES.has(transport.replacementTransport?.realType ?? transport.type)) continue;
    const cancelled = event.cancelled || journeyInfo.journeyCancelled;
    const boardTime = cancelled ? scheduled : actual;
    if (boardTime < now - STATUS_WINDOW_MS || boardTime > now + BOARD_WINDOW_MS) continue;
    const category = transport.category.trim();
    if (!category) continue;

    const direction = transport.direction;
    const destination =
      direction?.texts
        ?.map((text) => text.trim())
        .filter(Boolean)
        .join(" / ") ||
      direction?.stopPlaces?.map(nameOf).filter(Boolean).join(" / ") ||
      nameOf(journeyInfo.differingDestination) ||
      nameOf(journeyInfo.destination);
    const origin = nameOf(journeyInfo.differingOrigin) || nameOf(journeyInfo.origin);
    const place = type === "arrivals" ? origin : destination;
    if (!place) continue;

    const delay = Math.round((actual - scheduled) / 60_000);
    const train: Train = {
      brand: BRAND_BY_CATEGORY[category.toUpperCase()] ?? resolveBrand(category, "DB"),
      category,
      trainNumber: String(transport.journeyNumber),
      scheduledTime: formatTime(event.timeSchedule, "Europe/Berlin"),
      delay: !cancelled && delay > 0 ? delay : null,
      platform: event.platform?.name || event.platformSchedule?.name || null,
      status: cancelled ? "cancelled" : statusFromWindow(actual, now, STATUS_WINDOW_MS, type),
      info: messageText(event.messages),
      ...(type === "arrivals" ? { origin: place } : { destination: place }),
    };
    // The event ID is only unique within its journey.
    entries.push({ train, time: scheduled, id: JSON.stringify([event.journeyId, eventId]) });
  }

  const trains = dedupeSortLimit(
    entries,
    (entry) => entry.id,
    (a, b) => a.time - b.time,
    Infinity,
  ).map((entry) => entry.train);

  return {
    trains: (type === "arrivals" ? mergeArrivalOrigins(trains) : trains).slice(0, TRAIN_LIMIT),
    info: messageText(board.disruptionCommunications),
  };
}

function mergeArrivalOrigins(trains: Train[]): Train[] {
  const arrivals = new Map<string, Train>();
  for (const train of trains) {
    const { origin, ...details } = train;
    const key = JSON.stringify(details);
    const existing = arrivals.get(key);
    if (existing) {
      const origins = new Set([...(existing.origin?.split(" / ") ?? []), origin]);
      existing.origin = [...origins].join(" / ");
    } else {
      arrivals.set(key, train);
    }
  }
  return [...arrivals.values()];
}

function openBoardsError(error: ScraperError, upstream: ScraperUpstream): ScraperError {
  console.warn("[DB OpenBoards] Upstream request failed", {
    path: upstream.path,
    status: error.upstream?.status ?? error.statusCode,
  });

  const details = { cause: error, upstream: error.upstream };
  switch (error.statusCode) {
    case 401:
    case 403:
      return new ScraperError(
        "DB OpenBoards credentials were rejected.",
        503,
        error.timing,
        details,
      );
    case 429:
      return new ScraperError(error.message, 503, error.timing, details);
    case 404:
      return new ScraperError(
        "This station is not supported by DB OpenBoards.",
        404,
        error.timing,
        details,
      );
    case 502:
    case 504:
      return error;
    default:
      return new ScraperError(
        "Unable to load German train data. Please try again.",
        502,
        error.timing,
        details,
      );
  }
}

export async function scrapeGermanTrains(
  stationId: string,
  type: BoardType = "departures",
  env?: Record<string, unknown>,
): Promise<ScrapeResult> {
  const clientId = env?.DB_CLIENT_ID;
  const apiKey = env?.DB_API_KEY;
  if (typeof clientId !== "string" || !clientId || typeof apiKey !== "string" || !apiKey) {
    throw new ScraperError("DB OpenBoards credentials are not configured.", 500);
  }
  // Short/legacy IDs need a verified mapping. Padding can select an unrelated station.
  if (!/^DE\d{5}$/.test(stationId)) {
    throw new ScraperError("This station has no verified German EVA identifier.", 404);
  }

  const start = performance.now();
  const now = Date.now();
  const bucket = Math.floor(now / CACHE_BUCKET_MS) * CACHE_BUCKET_MS;
  const eva = EVA_OVERRIDES[stationId] ?? `80${stationId.slice(2)}`;
  const url = new URL(`${DB_BASE_URL}/${type}`);
  const upstream = { host: url.host, path: url.pathname };
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify([clientId, apiKey])),
  );
  const account = Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  // Cache API writes use GET keys. Include every variable that identifies the POST body.
  const cacheKey = `https://api.railradar24.com/__internal/db-openboards/v1/${account}/${type}/${eva}/${bucket}`;
  const timing = () => ({ fetchMs: performance.now() - start });
  let cache: Cache | undefined;
  try {
    cache = await caches.open("db-openboards");
    const cached = await cache.match(cacheKey);
    if (cached?.ok) {
      const result = toBoard(await cached.json(), type, eva, now);
      if (result) return { ...result, timing: timing() };
    }
  } catch {
    // Cache failures and invalid cached responses fall back to the upstream request.
  }

  let data: unknown;
  try {
    ({ data } = await fetchJsonWithTimeout<unknown>(url.href, "German", {
      method: "POST",
      redirect: "manual",
      headers: {
        "DB-Client-ID": clientId,
        "DB-Api-Key": apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        stopPlaceOrStation: { evaNumbers: [eva], boardConfigurations: ["NONE"] },
        // Cover the exact display window for every request sharing this cache key.
        timeWindow: {
          timeStart: new Date(bucket - STATUS_WINDOW_MS).toISOString(),
          timeEnd: new Date(bucket + CACHE_BUCKET_MS + BOARD_WINDOW_MS).toISOString(),
        },
        maxEntriesPerTransportType: 50,
        maxViaStops: 0,
        languages: ["deu"],
      }),
    }));
  } catch (error) {
    if (!(error instanceof ScraperError)) throw error;
    throw openBoardsError(error, upstream);
  }

  let result: ReturnType<typeof toBoard>;
  try {
    result = toBoard(data, type, eva, now);
  } catch (error) {
    throw new ScraperError("Invalid response from DB OpenBoards.", 502, timing(), {
      cause: error,
      upstream: { ...upstream, status: 200 },
    });
  }

  if (!result) {
    throw new ScraperError("This station is not supported by DB OpenBoards.", 404, timing(), {
      upstream: { ...upstream, status: 200 },
    });
  }

  try {
    await cache?.put(
      cacheKey,
      Response.json(data, {
        headers: { "Cache-Control": `public, max-age=${CACHE_TTL_SECONDS}` },
      }),
    );
  } catch {
    // Cache writes are optional; serve the valid upstream response.
  }
  return { ...result, timing: timing() };
}

import type { Train } from "@repo/data";

import { waitUntil } from "cloudflare:workers";

import {
  STATUS_WINDOW_MS,
  ScraperError,
  type ScraperErrorStatus,
  type ScraperUpstream,
  dedupeSortLimit,
  formatTime,
  type ScrapeResult,
  statusFromWindow,
} from "./core";
import { fetchJsonWithTimeout } from "./fetch";

const POLAND_BASE_URL = "https://pdp-api.plk-sa.pl/api/v1";
const POLAND_TIMEZONE = "Europe/Warsaw";
const TRAIN_LIMIT = 24;
const RECENT_WINDOW_MS = 10 * 60 * 1000;
const POLAND_HEADERS = {
  Accept: "application/json",
  "User-Agent": "RailRadar/1.0 (+https://railradar24.com)",
};
const POLAND_RAW_CACHE_TTL_MS = 15_000;
const POLAND_RAW_STALE_TTL_MS = 5 * 60 * 1000;
const POLAND_SCHEDULE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const POLAND_SCHEDULE_STALE_TTL_MS = 24 * 60 * 60 * 1000;
const POLAND_RETRY_DELAYS_MS = [250, 750] as const;
const POLAND_FETCH_TIMEOUT_MS = 8_000;
/** How long a failure without cached data to fall back on is answered from the cache. */
const POLAND_FAILURE_CACHE_TTL_MS = 15_000;
/** Longer than a load with every retry takes, so it only cuts off a request that hung. */
const POLAND_SHARED_LOAD_WAIT_MS =
  POLAND_FETCH_TIMEOUT_MS * (POLAND_RETRY_DELAYS_MS.length + 1) +
  POLAND_RETRY_DELAYS_MS.reduce((total, delay) => total + delay, 0) +
  1_000;
const POLAND_CACHE_NAME = "plk-pdp";
const POLAND_CACHE_KEY_PREFIX = "https://api.railradar24.com/__internal/plk-pdp/v1";

const POLAND_CARRIERS: Record<string, string> = {
  IC: "PKP Intercity",
  PR: "POLREGIO",
  KM: "KM",
  KD: "KD",
  KS: "KS",
  KW: "KW",
  KMŁ: "KMŁ",
  ŁKA: "ŁKA",
  SKMT: "SKM",
  SKM_3M: "SKM",
  SKM: "SKM",
  WKD: "Warszawska Kolej Dojazdowa",
  AR: "Arriva",
  RP: "Railpolonia",
  LEO: "Leo Express",
  "Leo Express": "Leo Express",
  RJ: "RegioJet",
  ODEG: "ODEG",
};

type PolandBoardType = "arrivals" | "departures";

interface PolandOperationResponse {
  generatedAt: string;
  trains?: PolandOperationTrain[] | null;
  stations?: Record<string, string> | null;
}

interface PolandOperationTrain {
  scheduleId: number;
  orderId: number;
  trainOrderId: number;
  operatingDate: string;
  trainStatus?: string | null;
  stations?: PolandOperationStop[] | null;
}

interface PolandOperationStop {
  stationId: number;
  plannedSequenceNumber?: number | null;
  actualSequenceNumber: number;
  plannedArrival?: string | null;
  plannedDeparture?: string | null;
  arrivalDelayMinutes?: number | null;
  departureDelayMinutes?: number | null;
  actualArrival?: string | null;
  actualDeparture?: string | null;
  isConfirmed: boolean;
  isCancelled: boolean;
}

interface PolandScheduleResponse {
  routes?: PolandScheduleRoute[] | null;
  dictionaries?: {
    stations?: Record<string, { id: number; name: string }> | null;
  } | null;
}

interface PolandScheduleRoute {
  scheduleId: number;
  orderId: number;
  name?: string | null;
  carrierCode?: string | null;
  nationalNumber?: string | null;
  commercialCategorySymbol?: string | null;
  stations?: PolandScheduleStop[] | null;
}

interface PolandScheduleStop {
  stationId: number;
  orderNumber: number;
  arrivalTrainNumber?: string | null;
  arrivalPlatform?: string | null;
  arrivalCommercialCategory?: string | null;
  departureTrainNumber?: string | null;
  departurePlatform?: string | null;
  departureCommercialCategory?: string | null;
}

interface ParsedTimeSpan {
  display: string;
  sortTime: number;
}

interface MappedTrain {
  key: string;
  train: Train;
  sortTime: number;
}

/** Cached upstream data or failure. Freshness is tracked here because the Cache API only knows expiry. */
type PolandCacheEntry<T> = { freshUntil: number; staleUntil: number } & (
  | { data: T }
  | {
      failure: {
        message: string;
        statusCode: ScraperErrorStatus;
        upstream?: ScraperUpstream;
      };
    }
);

type PolandLoad<T> = { data: T; fetchMs: number };

/** Upstream requests in progress in this isolate, so concurrent cache misses share one. */
const inFlightLoads = new Map<string, Promise<PolandLoad<unknown>>>();

function toPolandStationNumber(stationId: string): number {
  const match = stationId.match(/^PL(\d+)$/);
  if (!match) {
    throw new ScraperError("Unknown Polish station.", 404);
  }
  return Number(match[1]);
}

function buildPolandUrl(path: string, params: Record<string, string | number | boolean>): string {
  const url = new URL(`${POLAND_BASE_URL}${path}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, String(value));
  }
  return url.toString();
}

function routeKey(scheduleId: number, orderId: number): string {
  return `${scheduleId}:${orderId}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryablePolandError(error: unknown): boolean {
  if (!(error instanceof ScraperError)) return false;

  // A 429 means the hourly or daily key quota is spent, so retrying only burns more of it.
  const statusCode = Number(error.statusCode);
  return statusCode === 408 || (statusCode >= 500 && statusCode !== 501);
}

async function fetchPolandWithRetry<T>(
  url: string,
  headers: Record<string, string>,
): Promise<{ data: T; fetchMs: number }> {
  let totalFetchMs = 0;

  for (let attempt = 0; ; attempt++) {
    try {
      const result = await fetchJsonWithTimeout<T>(
        url,
        "Polish",
        { headers },
        POLAND_FETCH_TIMEOUT_MS,
      );
      return { data: result.data, fetchMs: totalFetchMs + result.fetchMs };
    } catch (error) {
      const delay = POLAND_RETRY_DELAYS_MS[attempt];
      if (!isRetryablePolandError(error) || delay == null) throw error;

      totalFetchMs += error instanceof ScraperError ? (error.timing?.fetchMs ?? 0) : 0;
      await sleep(delay);
    }
  }
}

/**
 * Runs `load` once per key in this isolate: a concurrent miss joins the request in progress
 * instead of spending more of the key's quota. The request that started the load keeps running
 * until it settles, so the others are not left waiting on a request that has ended. Joined
 * results report no fetch time, as they made no upstream request.
 */
async function loadShared<T>(
  key: string,
  load: () => Promise<PolandLoad<T>>,
): Promise<{ data: T; fetchMs: number | null }> {
  const pending = inFlightLoads.get(key) as Promise<PolandLoad<T>> | undefined;
  if (pending) {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const timedOut = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), POLAND_SHARED_LOAD_WAIT_MS);
    });
    try {
      const shared = await Promise.race([pending, timedOut]);
      if (shared) return { data: shared.data, fetchMs: null };
    } finally {
      clearTimeout(timer);
    }
    // The shared load never settled, so load independently.
    return load();
  }

  const promise = load().finally(() => {
    if (inFlightLoads.get(key) === promise) inFlightLoads.delete(key);
  });
  inFlightLoads.set(key, promise);
  try {
    waitUntil(promise.catch(() => {}));
  } catch {
    // Outside a request, such as in unit tests, there is nothing to keep alive.
  }
  return promise;
}

/**
 * Serves `load` through the colo's Cache API. Within `freshMs` the cached data is used as is.
 * After that a failed refresh falls back to the cached data until `staleMs` after it was
 * stored, and the failure itself counts as fresh for another `freshMs`. A failure with nothing
 * to fall back on is cached for 15 seconds. Either way a struggling upstream or a spent quota is
 * not hit by every request.
 */
async function getCachedPolandData<T>(
  key: string,
  freshMs: number,
  staleMs: number,
  load: () => Promise<PolandLoad<T>>,
): Promise<{ data: T; fetchMs: number | null }> {
  const url = `${POLAND_CACHE_KEY_PREFIX}/${key}`;
  let cache: Cache | undefined;
  let entry: PolandCacheEntry<T> | undefined;
  try {
    cache = await caches.open(POLAND_CACHE_NAME);
    const response = await cache.match(url);
    if (response?.ok) entry = await response.json<PolandCacheEntry<T>>();
  } catch {
    // A cache failure or unreadable entry falls back to the upstream request.
  }

  const now = Date.now();
  if (entry && entry.freshUntil > now) {
    // No upstream request was made, so there is no latency to report.
    if ("data" in entry) return { data: entry.data, fetchMs: null };
    const { message, statusCode, upstream } = entry.failure;
    throw new ScraperError(message, statusCode, undefined, { upstream });
  }
  const cached = entry && "data" in entry ? entry : undefined;

  async function store(next: PolandCacheEntry<T>) {
    const maxAge = Math.ceil((next.staleUntil - Date.now()) / 1000);
    if (maxAge <= 0) return;
    try {
      await cache?.put(
        url,
        Response.json(next, { headers: { "Cache-Control": `public, max-age=${maxAge}` } }),
      );
    } catch {
      // Cache writes are optional.
    }
  }

  try {
    const result = await loadShared(url, load);
    const storedAt = Date.now();
    await store({
      data: result.data,
      freshUntil: storedAt + freshMs,
      staleUntil: storedAt + staleMs,
    });
    return result;
  } catch (error) {
    if (cached && cached.staleUntil > Date.now()) {
      await store({ ...cached, freshUntil: Date.now() + freshMs });
      return {
        data: cached.data,
        fetchMs: error instanceof ScraperError ? (error.timing?.fetchMs ?? null) : null,
      };
    }

    if (error instanceof ScraperError) {
      const failedUntil = Date.now() + POLAND_FAILURE_CACHE_TTL_MS;
      await store({
        failure: {
          message: error.message,
          statusCode: error.statusCode,
          upstream: error.upstream,
        },
        freshUntil: failedUntil,
        staleUntil: failedUntil,
      });
    }
    throw error;
  }
}

function getOperationPlannedTime(
  stop: PolandOperationStop | undefined,
  type: PolandBoardType,
): ParsedTimeSpan | null {
  const plannedTime = getPlannedEventTime(stop, type);
  if (!plannedTime) return null;

  return parseIsoTime(plannedTime);
}

function getPlannedEventTime(
  stop: PolandOperationStop | undefined,
  type: PolandBoardType,
): string | null {
  if (!stop) return null;
  return type === "departures" ? (stop.plannedDeparture ?? null) : (stop.plannedArrival ?? null);
}

function parseIsoTime(value: string | null): ParsedTimeSpan | null {
  if (!value) return null;
  const date = new Date(value);
  const timestamp = date.getTime();
  if (Number.isNaN(timestamp)) return null;

  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: POLAND_TIMEZONE,
  }).formatToParts(date);
  const hours = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
  const minutes = Number(parts.find((part) => part.type === "minute")?.value ?? 0);

  return {
    display: `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`,
    sortTime: timestamp,
  };
}

function getDelay(stop: PolandOperationStop | undefined, type: PolandBoardType): number | null {
  if (!stop) return null;

  const delay = type === "departures" ? stop.departureDelayMinutes : stop.arrivalDelayMinutes;
  return delay != null && delay > 0 ? delay : null;
}

function getActualEventTime(
  stop: PolandOperationStop | undefined,
  type: PolandBoardType,
): string | null {
  if (!stop) return null;
  return type === "departures" ? (stop.actualDeparture ?? null) : (stop.actualArrival ?? null);
}

function getStatus(stop: PolandOperationStop | undefined, type: PolandBoardType): Train["status"] {
  if (!stop) return null;
  if (stop.isCancelled) return "cancelled";

  const actualTime = getActualEventTime(stop, type);
  if (!actualTime) return null;

  const timestamp = new Date(actualTime).getTime();
  const now = Date.now();
  return statusFromWindow(timestamp, now, STATUS_WINDOW_MS, type);
}

function shouldIncludeTrain(
  operation: PolandOperationTrain,
  stop: PolandOperationStop | undefined,
  type: PolandBoardType,
): boolean {
  if (!stop) return false;

  const plannedTime = getPlannedEventTime(stop, type);
  const actualTime = getActualEventTime(stop, type);
  if (!plannedTime && !actualTime) return false;
  if (stop.isCancelled) return true;

  if (actualTime) {
    return new Date(actualTime).getTime() >= Date.now() - RECENT_WINDOW_MS;
  }

  return operation.trainStatus?.toLowerCase() !== "completed";
}

function getTrainInfo(
  operation: PolandOperationTrain,
  stop: PolandOperationStop | undefined,
): string | null {
  if (stop && !stop.isConfirmed) return "Awaiting confirmation";

  const status = operation.trainStatus?.trim();
  if (!status) return null;

  const normalized = status.toLowerCase().replace(/[\s_-]+/g, "");
  if (normalized === "partialcancelled") return "Partially cancelled";
  if (normalized === "cancelled") return "Cancelled";

  return null;
}

function getStopSequence(stop: PolandOperationStop): number {
  return stop.plannedSequenceNumber ?? stop.actualSequenceNumber;
}

function findScheduleStop(
  schedule: PolandScheduleRoute | undefined,
  currentStationId: number,
  operationStop: PolandOperationStop | undefined,
): PolandScheduleStop | undefined {
  const candidates = schedule?.stations?.filter((stop) => stop.stationId === currentStationId);
  if (!candidates || candidates.length === 0) return undefined;

  const operationSequence = operationStop ? getStopSequence(operationStop) : null;
  return candidates.find((stop) => stop.orderNumber === operationSequence) ?? candidates[0];
}

function mapTrain(
  operation: PolandOperationTrain,
  currentStationId: number,
  type: PolandBoardType,
  schedule: PolandScheduleRoute | undefined,
  stationDict: Record<string, { id: number; name: string }>,
): MappedTrain | null {
  const operationStop = operation.stations?.find((stop) => stop.stationId === currentStationId);
  if (!shouldIncludeTrain(operation, operationStop, type)) return null;

  const scheduled = getOperationPlannedTime(operationStop, type);
  const actual = getActualEventTime(operationStop, type);
  const actualParsed = parseIsoTime(actual);
  const scheduleStop = findScheduleStop(schedule, currentStationId, operationStop);

  const trainNumber =
    (type === "departures"
      ? scheduleStop?.departureTrainNumber
      : scheduleStop?.arrivalTrainNumber) ??
    schedule?.nationalNumber ??
    String(operation.trainOrderId);

  const category =
    (type === "departures"
      ? scheduleStop?.departureCommercialCategory
      : scheduleStop?.arrivalCommercialCategory) ??
    schedule?.commercialCategorySymbol ??
    null;

  const platform =
    (type === "departures" ? scheduleStop?.departurePlatform : scheduleStop?.arrivalPlatform) ??
    null;

  const endpointName = getRouteEndpointName(
    schedule,
    operation,
    currentStationId,
    type,
    stationDict,
  );

  const brand = schedule?.carrierCode ? (POLAND_CARRIERS[schedule.carrierCode] ?? null) : null;

  const train: Train = {
    brand,
    category,
    trainNumber,
    ...(type === "departures"
      ? endpointName
        ? { destination: endpointName }
        : {}
      : endpointName
        ? { origin: endpointName }
        : {}),
    scheduledTime:
      scheduled?.display ?? actualParsed?.display ?? formatTime(actual, POLAND_TIMEZONE),
    delay: getDelay(operationStop, type),
    platform,
    status: getStatus(operationStop, type),
    info: getTrainInfo(operation, operationStop),
  };

  return {
    key: `${routeKey(operation.scheduleId, operation.orderId)}:${operation.operatingDate}`,
    train,
    sortTime: scheduled?.sortTime ?? actualParsed?.sortTime ?? Number.MAX_SAFE_INTEGER,
  };
}

function getRouteEndpointName(
  schedule: PolandScheduleRoute | undefined,
  operation: PolandOperationTrain,
  currentStationId: number,
  type: PolandBoardType,
  stationDict: Record<string, { id: number; name: string }>,
): string | null {
  const scheduleStops = schedule?.stations;
  const endpoint =
    scheduleStops && scheduleStops.length > 0
      ? [...scheduleStops].sort((a, b) => a.orderNumber - b.orderNumber)[
          type === "departures" ? scheduleStops.length - 1 : 0
        ]
      : [...(operation.stations ?? [])].sort((a, b) => getStopSequence(a) - getStopSequence(b))[
          type === "departures" ? (operation.stations?.length ?? 0) - 1 : 0
        ];
  if (!endpoint || endpoint.stationId === currentStationId) return null;

  return stationDict[String(endpoint.stationId)]?.name ?? null;
}

function stationDictionaryFromOperations(
  operationsData: PolandOperationResponse,
): Record<string, { id: number; name: string }> {
  return Object.fromEntries(
    Object.entries(operationsData.stations ?? {}).map(([id, name]) => [
      id,
      { id: Number(id), name },
    ]),
  );
}

async function getPolandSchedules(
  stationNumber: number,
  headers: Record<string, string>,
): Promise<PolandScheduleResponse> {
  const schedulesUrl = buildPolandUrl("/schedules", {
    stations: stationNumber,
    fullRoute: true,
    dictionaries: true,
  });

  try {
    const { data } = await getCachedPolandData(
      `schedules/${stationNumber}`,
      POLAND_SCHEDULE_CACHE_TTL_MS,
      POLAND_SCHEDULE_STALE_TTL_MS,
      () => fetchPolandWithRetry<PolandScheduleResponse>(schedulesUrl, headers),
    );
    return data;
  } catch {
    // Schedules only add names, numbers and platforms. The live operations still make a board.
    return {};
  }
}

async function getPolandData(
  stationNumber: number,
  apiKey: string,
): Promise<{
  operationsData: PolandOperationResponse;
  schedulesData: PolandScheduleResponse;
  fetchMs: number | null;
}> {
  const operationsUrl = buildPolandUrl("/operations", {
    stations: stationNumber,
    fullRoutes: true,
    withPlanned: true,
    pageSize: TRAIN_LIMIT,
  });
  const headers = { ...POLAND_HEADERS, "X-API-Key": apiKey };

  // One operations response serves both the arrivals and the departures board.
  const { data: operationsData, fetchMs } = await getCachedPolandData(
    `operations/${stationNumber}`,
    POLAND_RAW_CACHE_TTL_MS,
    POLAND_RAW_STALE_TTL_MS,
    () => fetchPolandWithRetry<PolandOperationResponse>(operationsUrl, headers),
  );
  const schedulesData = await getPolandSchedules(stationNumber, headers);

  return {
    operationsData,
    schedulesData: {
      ...schedulesData,
      dictionaries: {
        ...schedulesData.dictionaries,
        stations: {
          ...stationDictionaryFromOperations(operationsData),
          ...schedulesData.dictionaries?.stations,
        },
      },
    },
    fetchMs,
  };
}

export async function scrapePolandTrains(
  stationId: string,
  type: PolandBoardType = "departures",
  env?: Record<string, unknown>,
): Promise<ScrapeResult> {
  const stationNumber = toPolandStationNumber(stationId);
  const apiKey = env?.PLK_API_KEY as string | undefined;
  if (!apiKey) {
    throw new ScraperError("Polish train data source is not configured.", 500);
  }
  const { operationsData, schedulesData, fetchMs } = await getPolandData(stationNumber, apiKey);

  const scheduleMap = new Map<string, PolandScheduleRoute>();
  for (const route of schedulesData.routes ?? []) {
    scheduleMap.set(routeKey(route.scheduleId, route.orderId), route);
  }
  const stationDict = schedulesData.dictionaries?.stations ?? {};

  const operations = operationsData.trains ?? [];
  const stationOperations = operations.filter((operation) => {
    const stop = operation.stations?.find((item) => item.stationId === stationNumber);
    return shouldIncludeTrain(operation, stop, type);
  });

  if (stationOperations.length === 0) {
    return {
      trains: [],
      info: null,
      timing: { fetchMs },
    };
  }

  const mappedTrains = stationOperations
    .map((operation) =>
      mapTrain(
        operation,
        stationNumber,
        type,
        scheduleMap.get(routeKey(operation.scheduleId, operation.orderId)),
        stationDict,
      ),
    )
    .filter((entry): entry is MappedTrain => entry !== null);

  const trains = dedupeSortLimit(
    mappedTrains,
    (entry) => entry.key,
    (a, b) => a.sortTime - b.sortTime,
    TRAIN_LIMIT,
  ).map((entry) => entry.train);

  return {
    trains,
    info: null,
    timing: { fetchMs },
  };
}

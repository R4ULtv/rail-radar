import type { Train } from "@repo/data";

import {
  STATUS_WINDOW_MS,
  type ScrapeResult,
  formatTime,
  resolveBrand,
  statusFromWindow,
  stripCountryPrefix,
} from "./core";
import { fetchJsonWithTimeout } from "./fetch";

const IRAIL_BASE_URL = "https://api.irail.be/v1/liveboard/";
// iRail asks clients to identify themselves this way, so they can contact us instead of blocking.
const IRAIL_HEADERS = { "User-Agent": "RailRadar/1.0 (railradar24.com; contact@railradar24.com)" };

function convertBelgiumStationId(stationId: string): string {
  // Convert BE station ID to iRail format (e.g., "BE95000" -> "BE.NMBS.008895000")
  const numericPart = stripCountryPrefix(stationId);
  return `BE.NMBS.0088${numericPart}`;
}

function buildBelgiumUrl(stationId: string, arrivals: boolean): string {
  const convertedId = convertBelgiumStationId(stationId);
  const direction = arrivals ? "arrival" : "departure";
  return `${IRAIL_BASE_URL}?id=${convertedId}&arrdep=${direction}&format=json&lang=en`;
}

// iRail API types (only fields we use)
interface VehicleInfo {
  shortname: string;
  number: string;
  type: string;
}

interface PlatformInfo {
  name: string;
  normal: string;
}

interface LiveboardEntry {
  station: string;
  time: string;
  delay: string;
  canceled: string;
  left?: string;
  arrived?: string;
  vehicle: string;
  vehicleinfo: VehicleInfo;
  platform: string;
  platforminfo: PlatformInfo;
}

interface LiveboardResponse {
  departures?: { departure: LiveboardEntry[] };
  arrivals?: { arrival: LiveboardEntry[] };
}

function parseEpochSeconds(value: string | undefined): number | null {
  const n = parseInt(value ?? "", 10);
  return Number.isNaN(n) ? null : n;
}

function getBrand(type: string): string {
  return resolveBrand(type, "SNCB") ?? "SNCB";
}

function getBelgiumStatus(
  entry: LiveboardEntry,
  type: "arrivals" | "departures",
): "incoming" | "departing" | "cancelled" | null {
  if (entry.canceled === "1") return "cancelled";

  if (type === "departures" && entry.left === "1") return "departing";
  if (type === "arrivals" && entry.arrived === "1") return "incoming";

  // Check if train is within 5-minute window
  const seconds = parseEpochSeconds(entry.time);
  if (seconds === null) return null;
  const actualTime = (seconds + (parseEpochSeconds(entry.delay) ?? 0)) * 1000;
  const now = Date.now();
  return statusFromWindow(actualTime, now, STATUS_WINDOW_MS, type);
}

export async function scrapeBelgiumTrains(
  stationId: string,
  type: "arrivals" | "departures" = "departures",
): Promise<ScrapeResult> {
  const url = buildBelgiumUrl(stationId, type === "arrivals");
  const { data, fetchMs } = await fetchJsonWithTimeout<LiveboardResponse>(url, "Belgian", {
    headers: IRAIL_HEADERS,
  });

  if (!data || (!data.departures && !data.arrivals)) {
    return { trains: [], info: null, timing: { fetchMs } };
  }

  const entries = (
    type === "departures" ? (data.departures?.departure ?? []) : (data.arrivals?.arrival ?? [])
  ).slice(0, 16);

  const now = Date.now();
  const recentWindow = 5 * 60 * 1000;

  const filtered = entries.filter((entry) => {
    if (entry.canceled === "1") return true;
    if (type === "departures" && entry.left === "1") return true;
    if (type === "arrivals" && entry.arrived === "1") return true;
    const seconds = parseEpochSeconds(entry.time);
    if (seconds === null) return false;
    const actualTime = (seconds + (parseEpochSeconds(entry.delay) ?? 0)) * 1000;
    return actualTime >= now - recentWindow;
  });

  const trains: Train[] = filtered.map((entry) => {
    const delaySeconds = parseEpochSeconds(entry.delay) ?? 0;
    const delayMinutes = Math.round(delaySeconds / 60);

    const scheduledSeconds = parseEpochSeconds(entry.time);
    const scheduledIso =
      scheduledSeconds === null ? null : new Date(scheduledSeconds * 1000).toISOString();

    const train: Train = {
      brand: getBrand(entry.vehicleinfo.type),
      category: entry.vehicleinfo.type || null,
      trainNumber: entry.vehicleinfo.number,
      scheduledTime: formatTime(scheduledIso, "Europe/Brussels"),
      delay: delayMinutes || null,
      platform: entry.platforminfo?.name || entry.platform || null,
      status: getBelgiumStatus(entry, type),
      info: null,
    };

    if (type === "departures") {
      train.destination = entry.station;
    } else {
      train.origin = entry.station;
    }

    return train;
  });

  return {
    trains,
    info: null,
    timing: { fetchMs },
  };
}

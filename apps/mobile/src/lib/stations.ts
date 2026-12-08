import { lines } from "@repo/data/lines";
import type { Station } from "@repo/data/types";
import { readAsStringAsync } from "expo-file-system/legacy";

import { distanceKm } from "@/lib/distance";
import { parseStations } from "@/lib/parse-stations";
import { createStationSearch } from "@/lib/station-search-index";

export type StationSearch = Awaited<ReturnType<typeof createStationSearch>>;
export type NearbyStation = Station & { distance: number };

interface LoadedStations {
  url: string;
  stations: Promise<Station[]>;
  byId?: Promise<Map<string, Station>>;
  search?: Promise<StationSearch>;
}

let loaded: LoadedStations | null = null;

async function readStations(url: string): Promise<Station[]> {
  // SDK 55's File.text() incorrectly requires write permission on iOS. Bundled
  // assets are read-only; the legacy async reader correctly requires only read.
  return parseStations(await readAsStringAsync(url));
}

function load(url: string): LoadedStations {
  if (loaded?.url !== url) {
    const stations = readStations(url);
    // A failed load is retried on the next call.
    stations.catch(() => {
      if (loaded?.stations === stations) loaded = null;
    });
    loaded = { url, stations };
  }
  return loaded;
}

/**
 * Reads the station GeoJSON the map shows (bundled, or the downloaded update), so searching
 * and nearby stations work offline and the location never leaves the device.
 * The stations are read once per file.
 */
export function loadStations(url: string): Promise<Station[]> {
  return load(url).stations;
}

/** The same stations by ID, e.g. to name a line's stops. */
export function loadStationsById(url: string): Promise<Map<string, Station>> {
  const current = load(url);
  current.byId ??= current.stations.then(
    (stations) => new Map(stations.map((station) => [station.id, station])),
  );
  return current.byId;
}

/**
 * The search index over the same stations, and the lines. Its preparation yields between batches so the map,
 * keyboard and sheets remain responsive while it is built.
 */
export function loadStationSearch(url: string): Promise<StationSearch> {
  const current = load(url);
  if (!current.search) {
    const search = current.stations.then(async (stations) => {
      // Parsing and the index's first batch must not share one uninterrupted JS turn.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      return createStationSearch(stations, lines);
    });
    search.catch(() => {
      if (current.search === search) current.search = undefined;
    });
    current.search = search;
  }
  return current.search;
}

type StationWithGeo = Station & { geo: NonNullable<Station["geo"]> };

function stationDistance(from: StationWithGeo, to: StationWithGeo) {
  return distanceKm({ latitude: from.geo.lat, longitude: from.geo.lng }, to.geo);
}

function nearestStations(
  stations: Station[],
  from: StationWithGeo,
  type: Station["type"],
  limit: number,
): NearbyStation[] {
  const result: NearbyStation[] = [];
  for (const station of stations) {
    if (station.type !== type || station.id === from.id || !station.geo) continue;
    // Stations in the same hub are listed as connections instead.
    if (from.hub && station.hub === from.hub) continue;
    const distance = stationDistance(from, { ...station, geo: station.geo });
    if (result.length === limit && distance >= result[limit - 1]!.distance) continue;

    let index = result.findIndex((candidate) => candidate.distance >= distance);
    if (index === -1) index = result.length;
    result.splice(index, 0, { ...station, distance });
    if (result.length > limit) result.pop();
  }
  return result;
}

/** How many connections and nearby stations a station lists together, like the web. */
export const nearbyStationCount = 4;

const connectionTypeOrder = { rail: 0, metro: 1, light: 2, freight: 3 };

export interface StationNeighbors {
  /** The other stations in its hub, a short walk away: train stations first, then the nearest. */
  connections: NearbyStation[];
  nearby: NearbyStation[];
}

const noNeighbors: StationNeighbors = { connections: [], nearby: [] };

/**
 * Like the web's station page: the stations in its hub, then the closest train stations plus the
 * closest metro stop. A metro or light rail stop gets the closest stop of its own kind instead.
 */
export function findStationNeighbors(stations: Station[], station: Station): StationNeighbors {
  if (!station.geo) return noNeighbors;
  // Saved stations and older links don't carry the hub, so it comes from the station file.
  const hub = stations.find((candidate) => candidate.id === station.id)?.hub ?? station.hub;
  const from: StationWithGeo = { ...station, hub, geo: station.geo };

  const connections: NearbyStation[] = [];
  if (hub) {
    for (const other of stations) {
      if (other.hub !== hub || other.id === from.id || !other.geo) continue;
      connections.push({ ...other, distance: stationDistance(from, { ...other, geo: other.geo }) });
    }
    connections.sort(
      (a, b) =>
        connectionTypeOrder[a.type] - connectionTypeOrder[b.type] || a.distance - b.distance,
    );
  }

  const nearby = [
    ...nearestStations(stations, from, "rail", nearbyStationCount),
    ...nearestStations(stations, from, station.type === "rail" ? "metro" : station.type, 1),
  ]
    .sort((a, b) => a.distance - b.distance)
    .slice(0, Math.max(0, nearbyStationCount - connections.length));
  return { connections, nearby };
}

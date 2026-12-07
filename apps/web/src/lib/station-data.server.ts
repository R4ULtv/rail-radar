import "@tanstack/react-start/server-only";

import { redirect } from "@tanstack/react-router";
import {
  COUNTRY_CODES,
  COUNTRY_MAP,
  COUNTRY_SLUG,
  getCountry,
  getCountryBySlug,
  getCountrySlug,
} from "@repo/data/countries";
import { getCountryStationBounds, getStationsByCountry } from "@repo/data/directory";
import { getStationLines } from "@repo/data/lines";
import { getStationConnections, stationById } from "@repo/data/stations";
import nearbyStationIds from "virtual:nearby-stations";
import { resolveNearbyStations, stationDistance } from "@/lib/nearby-stations";
import type { NearbyStation, StationWithGeo } from "@/lib/nearby-stations";
import { getLineColor } from "@/lib/line-colors";
import type { Metadata } from "@/lib/metadata";
import { isStationPagePrerendered } from "@/lib/station-prerender";
import { getStationPhotoManifest } from "@/lib/station-photo-manifest.server";

export type { NearbyStation, StationWithGeo } from "@/lib/nearby-stations";
/**
 * The country directory only renders a name and a link per station, and it lists up to
 * ~6k of them, so its loader data (serialized into the page for hydration) carries only
 * those. `prerendered` is omitted rather than `false` to keep the payload small.
 */
export type DirectoryStation = { id: string; name: string; prerendered?: true };

const MAX_HUBS = 24;

export function getRailStation(id: string): StationWithGeo | null {
  const station = stationById.get(id);
  if (!station?.geo || station.type !== "rail") return null;
  return station as StationWithGeo;
}

export function getNearbyStations(station: StationWithGeo): NearbyStation[] {
  return resolveNearbyStations(station, nearbyStationIds[station.id] ?? [], stationById);
}

export type StationConnection = NearbyStation & {
  lines: { id: string; code: string | null; name: string; color: string }[];
};

/** Connections and nearby stations share one column, so together they list at most this many. */
const LISTED_STATIONS = 4;

const connectionTypeOrder = { rail: 0, metro: 1, light: 2, freight: 3 };

/** The stations in this station's hub, which passengers can walk to: rail first, then nearest. */
export function getConnections(station: StationWithGeo): StationConnection[] {
  return getStationConnections(station.id)
    .flatMap((other) => {
      if (!other.geo) return [];
      const withGeo = { ...other, geo: other.geo };
      return {
        ...withGeo,
        distance: stationDistance(station, withGeo),
        lines: getStationLines(other.id).map((line) => ({
          id: line.id,
          code: line.code,
          name: line.name,
          color: getLineColor(line),
        })),
      };
    })
    .sort(
      (a, b) =>
        connectionTypeOrder[a.type] - connectionTypeOrder[b.type] || a.distance - b.distance,
    );
}

function getStationMetadata(station: StationWithGeo): Metadata {
  const country = getCountry(station.id, { format: "name" });
  const description = `Live train departures and arrivals at ${station.name}, ${country}. Check real-time delays, platform numbers, and schedules updated every 30 seconds.`;

  return {
    title: `${station.name} - Live Departures & Arrivals`,
    description,
    alternates: {
      canonical: `/station/${station.id}`,
    },
    openGraph: {
      title: `${station.name} - Live Departures & Arrivals | Rail Radar`,
      description,
      images: [
        {
          url: `/media/og?id=${station.id}`,
          width: 1200,
          height: 630,
          alt: `${station.name} station map`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${station.name} - Live Departures & Arrivals | Rail Radar`,
      description,
      images: [`/media/og?id=${station.id}`],
    },
  };
}

export function getStationPageData(id: string) {
  const mapStation = stationById.get(id);
  if (
    mapStation?.geo &&
    (mapStation.type === "metro" || mapStation.type === "light" || mapStation.type === "freight")
  ) {
    // Keep these URLs available for dedicated station pages in the future.
    throw redirect({
      to: "/",
      search: {
        station: mapStation.id,
        lat: mapStation.geo.lat,
        lng: mapStation.geo.lng,
        zoom: 15,
      },
      statusCode: 302,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const station = getRailStation(id);
  if (!station) return null;

  const code = getCountry(station.id);
  const connections = getConnections(station);
  return {
    station,
    photos: getStationPhotoManifest(station.id)?.images ?? [],
    connections,
    nearbyStations: getNearbyStations(station).slice(
      0,
      Math.max(0, LISTED_STATIONS - connections.length),
    ),
    code,
    countryCode: code?.toUpperCase() ?? null,
    country: getCountry(station.id, { format: "name" }),
    countrySlug: code ? getCountrySlug(code) : null,
    metadata: getStationMetadata(station),
  };
}

function pageCopy(countryName: string, count: number) {
  return {
    title: `Train Stations in ${countryName} - Live Departures & Arrivals`,
    description: `Browse all ${count.toLocaleString("en-US")} train stations in ${countryName} on Rail Radar. Find live departures, arrivals, real-time delays, and platform information for every station.`,
  };
}

function getCountryMetadata(slug: string, countryName: string, count: number): Metadata {
  const { title, description } = pageCopy(countryName, count);

  return {
    title,
    description,
    alternates: {
      canonical: `/stations/${slug}`,
    },
    openGraph: {
      title: `${title} | Rail Radar`,
      description,
      images: [
        {
          url: "/assets/social/stations.webp",
          width: 1200,
          height: 630,
          alt: `Rail Radar - Train stations in ${countryName}`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} | Rail Radar`,
      description,
      images: ["/assets/social/stations.webp"],
    },
  };
}

function toDirectoryStation(station: StationWithGeo): DirectoryStation {
  const { id, name } = station;
  return isStationPagePrerendered(station) ? { id, name, prerendered: true } : { id, name };
}

function indexKey(name: string): string {
  const first = name.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().charAt(0).toUpperCase();

  return /[A-Z]/.test(first) ? first : "#";
}

function boundsToView(bounds: [number, number, number, number]) {
  const [west, south, east, north] = bounds;
  const lat = (south + north) / 2;
  const lng = (west + east) / 2;
  const maxSpan = Math.max(north - south, east - west) || 1;
  const zoom = Math.floor(Math.log2(360 / maxSpan));

  return {
    lat: +lat.toFixed(4),
    lng: +lng.toFixed(4),
    zoom: Math.min(Math.max(zoom, 3), 18),
  };
}

export function getCountryStationsPageData(slug: string) {
  const code = getCountryBySlug(slug);
  if (!code) return null;

  const allStations = getStationsByCountry().get(code) ?? [];
  const bounds = getCountryStationBounds().get(code);
  if (allStations.length === 0 || !bounds) return null;

  const countryName = COUNTRY_MAP[code];
  const sections = new Map<string, DirectoryStation[]>();
  for (const station of allStations) {
    const key = indexKey(station.name);
    (sections.get(key) ?? sections.set(key, []).get(key)!).push(toDirectoryStation(station));
  }

  const alphabeticalSections = [...sections]
    .sort(([a], [b]) => (a === "#" ? 1 : b === "#" ? -1 : a.localeCompare(b)))
    .map(([letter, sectionStations]) => ({ letter, stations: sectionStations }));
  const hubs = allStations
    .filter((station) => station.importance <= 2)
    .sort((a, b) => a.importance - b.importance || a.name.localeCompare(b.name))
    .slice(0, MAX_HUBS)
    .map(toDirectoryStation);

  return {
    slug,
    code,
    countryName,
    count: allStations.length,
    bounds,
    mapView: boundsToView(bounds),
    hubs,
    sections: alphabeticalSections,
    metadata: getCountryMetadata(slug, countryName, allStations.length),
  };
}

export function getStationsDirectoryPageData() {
  const countries = COUNTRY_CODES.map((code) => ({
    code,
    name: COUNTRY_MAP[code],
    slug: COUNTRY_SLUG[code],
    count: getStationsByCountry().get(code)?.length ?? 0,
  }))
    .filter((country) => country.count > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
  const totalStations = countries.reduce((total, country) => total + country.count, 0);

  return {
    countries,
    totalStations,
    metadata: {
      title: "Train Stations - Browse by Country",
      description: `Browse ${totalStations.toLocaleString("en-US")} train stations across ${countries.length} European countries on Rail Radar. Find live departures, arrivals, and real-time schedules for every station.`,
      alternates: {
        canonical: "/stations",
      },
      openGraph: {
        images: [
          {
            url: "/assets/social/stations.webp",
            width: 1200,
            height: 630,
            alt: "Rail Radar - Train stations across Europe",
          },
        ],
      },
      twitter: {
        card: "summary_large_image",
      },
    } satisfies Metadata,
  };
}

import { stations } from "@repo/data/stations";
import type { Station } from "@repo/data/types";

import { getScraperForStation } from "../scrapers";

type StationWithGeo = Station & { type: "rail"; geo: { lat: number; lng: number } };

/** A station farther than this isn't "nearby", e.g. for someone outside every covered country. */
export const NEAREST_STATION_MAX_KM = 50;

const EARTH_RADIUS_KM = 6371;
const DEG_TO_RAD = Math.PI / 180;

let liveRailStations: StationWithGeo[] | undefined;

/** Rail stations with a live board: metro, light rail and freight have none. */
function getLiveRailStations() {
  return (liveRailStations ??= stations.filter(
    (station): station is StationWithGeo =>
      station.type === "rail" &&
      station.geo !== undefined &&
      getScraperForStation(station.id) !== null,
  ));
}

function distanceKm(lat: number, lng: number, to: StationWithGeo["geo"]) {
  const dLat = (to.lat - lat) * DEG_TO_RAD;
  const dLng = (to.lng - lng) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat * DEG_TO_RAD) * Math.cos(to.lat * DEG_TO_RAD) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** The closest rail station with a live board, or null when none is within the limit. */
export function findNearestLiveStation(lat: number, lng: number) {
  let nearest: StationWithGeo | null = null;
  let nearestDistance = NEAREST_STATION_MAX_KM;

  for (const station of getLiveRailStations()) {
    const distance = distanceKm(lat, lng, station.geo);
    if (distance <= nearestDistance) {
      nearest = station;
      nearestDistance = distance;
    }
  }

  return nearest && { ...nearest, distance: Math.round(nearestDistance * 1000) / 1000 };
}

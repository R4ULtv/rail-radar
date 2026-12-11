/**
 * The last good board of each station, kept for a few minutes in the colo's Cache API. It is
 * served when the provider fails, and to crawlers, which never trigger a provider request.
 * The board's own timestamp tells clients how old it is.
 */
const CACHE_NAME = "station-boards-stale";
const MAX_AGE_SECONDS = 5 * 60;

type BoardType = "arrivals" | "departures";

const keyFor = (stationId: string, type: BoardType) =>
  `https://api.railradar24.com/__internal/station-boards/v1/${encodeURIComponent(stationId)}/${type}`;

export async function storeStaleBoard(stationId: string, type: BoardType, board: unknown) {
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(
      keyFor(stationId, type),
      Response.json(board, { headers: { "Cache-Control": `public, max-age=${MAX_AGE_SECONDS}` } }),
    );
  } catch {
    // The fallback is optional.
  }
}

export async function readStaleBoard<T>(stationId: string, type: BoardType): Promise<T | null> {
  try {
    const cache = await caches.open(CACHE_NAME);
    const response = await cache.match(keyFor(stationId, type));
    return response?.ok ? await response.json<T>() : null;
  } catch {
    return null;
  }
}

/** A provider failure worth covering with an older board, as opposed to a request error. */
export function isTransientStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

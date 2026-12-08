"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { XIcon } from "lucide-react";
import { Button } from "@repo/ui/components/button";
import { Spinner } from "@repo/ui/components/spinner";
import { useHomeSearch } from "@/hooks/use-home-search";
import { useSelectedStation } from "@/hooks/use-selected-station";
import {
  APIError,
  apiFetcher,
  buildApiUrl,
  endpoints,
  type NearestStationResponse,
} from "@/lib/api";
import type { UserLocation } from "@/lib/user-location";

// A moving train covers kilometers in minutes, so only a fresh position will do.
const PRECISE_LOCATION: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 15000,
  maximumAge: 30000,
};
// GPS often can't get a fix inside a carriage; the network position still names the station.
const COARSE_LOCATION: PositionOptions = { ...PRECISE_LOCATION, enableHighAccuracy: false };

type FinderState =
  | { status: "idle" }
  | { status: "locating" }
  | { status: "error"; message: string; canRetry: boolean };

function getPosition(options: PositionOptions) {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

async function getCurrentPosition() {
  try {
    return await getPosition(PRECISE_LOCATION);
  } catch (error) {
    if (error instanceof GeolocationPositionError && error.code === error.PERMISSION_DENIED) {
      throw error;
    }
    return getPosition(COARSE_LOCATION);
  }
}

function errorState(error: unknown): FinderState {
  if (error instanceof GeolocationPositionError) {
    return error.code === error.PERMISSION_DENIED
      ? {
          status: "error",
          message: "Allow location access to find the closest station.",
          canRetry: false,
        }
      : { status: "error", message: "Couldn't find your location.", canRetry: true };
  }
  if (error instanceof APIError && error.status === 404) {
    return { status: "error", message: error.message, canRetry: false };
  }
  return { status: "error", message: "Couldn't load the closest station.", canRetry: true };
}

/**
 * Opens the closest rail station with a live board when the map is opened with `?nearby`
 * (the `/nearby` short link printed on QR codes).
 */
export function NearbyStationFinder({
  onLocation,
}: {
  onLocation: (location: UserLocation) => void;
}) {
  const { search, setSearch } = useHomeSearch();
  const { selectStation } = useSelectedStation();
  const [state, setState] = useState<FinderState>({ status: "idle" });
  const requested = search.nearby === true;

  const finish = useEffectEvent((result: NearestStationResponse | FinderState) => {
    // Drop the param first, so a reload or a shared link keeps the station but doesn't search again.
    void setSearch({ nearby: null });
    if ("id" in result) {
      setState({ status: "idle" });
      selectStation(result);
    } else {
      setState(result);
    }
  });

  const reportLocation = useEffectEvent((location: UserLocation) => onLocation(location));

  useEffect(() => {
    if (!requested) return;
    if (!navigator.geolocation) {
      finish({
        status: "error",
        message: "This browser can't share your location.",
        canRetry: false,
      });
      return;
    }

    const controller = new AbortController();
    setState({ status: "locating" });

    void (async () => {
      try {
        const { coords } = await getCurrentPosition();
        if (controller.signal.aborted) return;

        const location = {
          latitude: Math.round(coords.latitude * 1000000) / 1000000,
          longitude: Math.round(coords.longitude * 1000000) / 1000000,
        };
        reportLocation(location);

        const station = await apiFetcher<NearestStationResponse>(
          buildApiUrl(endpoints.nearestStation(location.latitude, location.longitude)),
          { signal: controller.signal },
        );
        if (!controller.signal.aborted) finish(station);
      } catch (error) {
        if (!controller.signal.aborted) finish(errorState(error));
      }
    })();

    return () => controller.abort();
  }, [requested]);

  if (state.status === "idle") return null;

  return (
    <div className="pointer-events-none absolute inset-x-4 bottom-10 z-40 flex justify-center">
      <div
        role="status"
        className="pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-full bg-card py-1.5 pr-1.5 pl-4 text-sm text-card-foreground shadow-md ring-1 ring-foreground/5 dark:ring-foreground/10"
      >
        {state.status === "locating" ? (
          <>
            <Spinner className="text-muted-foreground" />
            <span className="py-1 pr-2.5">Finding the closest station…</span>
          </>
        ) : (
          <>
            <span>{state.message}</span>
            {state.canRetry && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void setSearch({ nearby: true })}
              >
                Try again
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Dismiss"
              onClick={() => setState({ status: "idle" })}
            >
              <XIcon />
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

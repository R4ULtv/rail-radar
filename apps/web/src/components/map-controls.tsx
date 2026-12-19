import * as React from "react";
import { Marker, useMap } from "react-map-gl/mapbox";
import { CompassIcon, LocateFixedIcon, LocateIcon, MinusIcon, PlusIcon } from "lucide-react";
import { Button } from "@repo/ui/components/button";
import { ButtonGroup } from "@repo/ui/components/button-group";
import { cn } from "@repo/ui/lib/utils";
import { useSelectedStation } from "@/hooks/use-selected-station";

const LOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: false,
  timeout: 10000,
  maximumAge: 30000,
};

function getGeolocationErrorMessage(error: GeolocationPositionError) {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return "Location permission was denied.";
    case error.POSITION_UNAVAILABLE:
      return "Location is currently unavailable.";
    case error.TIMEOUT:
      return "Location request timed out.";
    default:
      return error.message || "Location request failed.";
  }
}

type UserLocation = {
  longitude: number;
  latitude: number;
};

type MapControlsProps = {
  children?: React.ReactNode;
  userLocation: UserLocation | null;
  isAutoLocating: boolean;
  onUserLocationChange: (location: UserLocation) => void;
};

export function MapControls({
  children,
  userLocation,
  isAutoLocating,
  onUserLocationChange,
}: MapControlsProps) {
  const { current: map } = useMap();
  const { selectedStation } = useSelectedStation();
  const [bearing, setBearing] = React.useState(0);
  const [isRequestingLocation, setIsRequestingLocation] = React.useState(false);
  const isLocating = isAutoLocating || isRequestingLocation;
  const [indicator, setIndicator] = React.useState({ locating: isLocating, visible: false });
  if (indicator.locating !== isLocating) {
    setIndicator({ locating: isLocating, visible: false });
  }
  const showLocatingIndicator = isLocating && indicator.visible;

  React.useEffect(() => {
    if (!isLocating) return;

    const timeoutId = setTimeout(() => {
      setIndicator({ locating: true, visible: true });
    }, 300);

    return () => clearTimeout(timeoutId);
  }, [isLocating]);

  React.useEffect(() => {
    if (!map) return;

    const handleRotate = () => {
      setBearing(map.getBearing());
    };

    map.on("rotate", handleRotate);
    return () => {
      map.off("rotate", handleRotate);
    };
  }, [map]);

  const handleZoomIn = React.useCallback(() => {
    map?.zoomIn();
  }, [map]);

  const handleZoomOut = React.useCallback(() => {
    map?.zoomOut();
  }, [map]);

  const fetchLocation = React.useCallback(
    (flyTo = false) => {
      if (!navigator.geolocation) return;

      if (flyTo) setIsRequestingLocation(true);

      navigator.geolocation.getCurrentPosition(
        (position) => {
          const { longitude, latitude } = position.coords;
          onUserLocationChange({ longitude, latitude });
          if (flyTo) setIsRequestingLocation(false);
          if (flyTo) {
            map?.flyTo({ center: [longitude, latitude], zoom: 14 });
          }
        },
        (error) => {
          if (flyTo) setIsRequestingLocation(false);
          if (flyTo) {
            console.info("Geolocation unavailable:", getGeolocationErrorMessage(error));
          }
        },
        LOCATION_OPTIONS,
      );
    },
    [map, onUserLocationChange],
  );

  const handleLocate = React.useCallback(() => {
    if (isLocating) return;
    fetchLocation(true);
  }, [fetchLocation, isLocating]);

  React.useEffect(() => {
    if (!navigator.geolocation || !navigator.permissions) return;

    let cancelled = false;
    let intervalId: ReturnType<typeof setInterval> | undefined;

    navigator.permissions
      .query({ name: "geolocation" })
      .then((result) => {
        if (!cancelled && result.state === "granted") {
          intervalId = setInterval(fetchLocation, 30000);
        }
      })
      .catch(() => {
        // Permissions API not supported or error - silently ignore
      });

    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [fetchLocation]);

  const handleResetBearing = React.useCallback(() => {
    map?.easeTo({ bearing: 0, pitch: 0 });
  }, [map]);

  const handleKeyboardShortcut = React.useEffectEvent((event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") {
      return;
    }

    switch (event.key) {
      case "+":
      case "=":
        handleZoomIn();
        break;
      case "-":
        handleZoomOut();
        break;
      case "l":
      case "L":
        handleLocate();
        break;
      case "n":
      case "N":
        handleResetBearing();
        break;
    }
  });

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest('[role="dialog"]')) return;
      handleKeyboardShortcut(event);
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <>
      {userLocation && (
        <Marker longitude={userLocation.longitude} latitude={userLocation.latitude} anchor="center">
          <div className="relative flex items-center justify-center">
            <div className="absolute rounded-full bg-accent/20 size-8" />
            <div className="absolute rounded-full bg-accent/40 size-5 motion-safe:animate-ping" />
            <div className="size-4 rounded-full border-2 border-white bg-accent shadow-md z-10" />
          </div>
        </Marker>
      )}
      <div
        className={cn(
          "pointer-events-none absolute inset-0 flex flex-col items-end justify-end gap-2 p-4",
          // On mobile the station drawer covers the bottom, so the controls sit in a row under
          // the search bar (top-4, h-9). On desktop, align with the close button beside the
          // 24rem station panel.
          selectedStation &&
            "max-md:flex-row max-md:items-start max-md:pt-[calc(--spacing(4)+(--spacing(9))+(--spacing(3)))] md:pr-[25.75rem] md:max-lg:pb-8",
        )}
      >
        {children}
        <div className="pointer-events-auto z-30 flex gap-2 [flex-direction:inherit]">
          <Button
            variant="outline"
            size="icon-sm"
            onClick={handleResetBearing}
            aria-label="Reset bearing"
            className="size-9 bg-card md:size-8 dark:bg-card"
          >
            <CompassIcon
              style={{ transform: `rotate(${-bearing - 45}deg)` }}
              className="transition-transform"
            />
          </Button>

          <Button
            variant="outline"
            size="icon-sm"
            onClick={handleLocate}
            disabled={isLocating}
            aria-label={isLocating ? "Finding your location" : "Locate me"}
            aria-busy={isLocating}
            className="size-9 bg-card md:size-8 dark:bg-card"
          >
            <span
              data-icon="inline-start"
              className={showLocatingIndicator ? "motion-safe:animate-pulse" : undefined}
            >
              {userLocation ? <LocateFixedIcon /> : <LocateIcon />}
            </span>
          </Button>

          <ButtonGroup orientation="vertical" className="hidden md:flex">
            <Button
              variant="outline"
              size="icon-sm"
              onClick={handleZoomIn}
              aria-label="Zoom in"
              className="bg-card dark:bg-card"
            >
              <PlusIcon />
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              onClick={handleZoomOut}
              aria-label="Zoom out"
              className="bg-card dark:bg-card"
            >
              <MinusIcon />
            </Button>
          </ButtonGroup>
        </div>
      </div>
    </>
  );
}

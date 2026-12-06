<script lang="ts">
  import type { Station } from "@repo/data";
  import * as maplibregl from "#lib/maplibre.ts";
  import type { ExpressionSpecification, GeoJSONSource, Map, Marker } from "maplibre-gl";
  import { onDestroy, onMount } from "svelte";
  import { STATION_TYPE_COLOR } from "#lib/station-colors.ts";
  import {
    findDuplicateStationIds,
    stationMatchesFilters,
    type StationImportanceFilter,
    type StationTypeFilter,
  } from "#lib/station-filters.ts";
  import { roundCoordinate } from "#lib/stations.ts";

  const SOURCE_ID = "stations-source";
  const LAYER_ID = "stations-layer";
  const SELECTED_STATION_ZOOM = 10;
  const DIMMED_FILL_OPACITY = 0.02;
  const DIMMED_STROKE_OPACITY = 0.01;

  let {
    stations,
    selectedStationId,
    isAddingStation,
    search,
    typeFilter,
    importanceFilter,
    onSelectStation,
    onMarkerDragEnd,
    onMapClick,
    onSetStationLocation,
  }: {
    stations: Station[];
    selectedStationId: string | null;
    isAddingStation: boolean;
    search: string;
    typeFilter: StationTypeFilter;
    importanceFilter: StationImportanceFilter;
    onSelectStation: (id: string) => void;
    onMarkerDragEnd: (id: string, lat: number, lng: number) => void;
    onMapClick: (lat: number, lng: number) => void;
    onSetStationLocation: (lat: number, lng: number) => void;
  } = $props();

  let container: HTMLDivElement | null = null;
  let map: Map | null = null;
  let marker: Marker | null = null;
  let loaded = $state(false);
  let mapError = $state<string | null>(null);

  const selectedStation = $derived(
    selectedStationId ? stations.find((station) => station.id === selectedStationId) : null,
  );
  const isPlacingStation = $derived(Boolean(selectedStation && !selectedStation.geo));
  const duplicateStationIds = $derived(findDuplicateStationIds(stations));
  const visibleStationIds = $derived(
    new Set(
      stations
        .filter((station) =>
          stationMatchesFilters(station, search, typeFilter, importanceFilter, duplicateStationIds),
        )
        .map((station) => station.id),
    ),
  );

  function makeGeojson() {
    return {
      type: "FeatureCollection" as const,
      features: stations
        .filter((station) => station.geo && station.id !== selectedStationId)
        .map((station) => ({
          type: "Feature" as const,
          properties: {
            id: station.id,
            type: station.type,
            importance: station.importance,
            searchText: `${station.id} ${station.name}`.toLowerCase(),
            duplicate: duplicateStationIds.has(station.id),
          },
          geometry: {
            type: "Point" as const,
            coordinates: [station.geo!.lng, station.geo!.lat],
          },
        })),
    };
  }

  function syncSource() {
    if (!map || !loaded) return;
    const source = map.getSource(SOURCE_ID) as GeoJSONSource | undefined;
    if (source) source.setData(makeGeojson());
  }

  function makeMatchExpression(
    searchValue: string,
    typeFilterValue: StationTypeFilter,
    importanceFilterValue: StationImportanceFilter,
  ): boolean | ExpressionSpecification {
    const conditions: ExpressionSpecification[] = [];
    const query = searchValue.trim().toLowerCase();

    if (query) conditions.push(["in", query, ["get", "searchText"]]);
    if (typeFilterValue !== "all" && typeFilterValue !== "duplicate") {
      conditions.push(["==", ["get", "type"], typeFilterValue]);
    }
    if (typeFilterValue === "duplicate") {
      conditions.push(["==", ["get", "duplicate"], true]);
    }
    if (importanceFilterValue !== "any") {
      conditions.push(["==", ["get", "importance"], Number(importanceFilterValue)]);
    }

    if (conditions.length === 0) return true;
    if (conditions.length === 1) return conditions[0];
    return ["all", ...conditions];
  }

  function makeOpacityExpression(
    dimmedOpacity: number,
    searchValue = search,
    typeFilterValue = typeFilter,
    importanceFilterValue = importanceFilter,
  ): number | ExpressionSpecification {
    const matchExpression = makeMatchExpression(
      searchValue,
      typeFilterValue,
      importanceFilterValue,
    );
    return matchExpression === true ? 1 : ["case", matchExpression, 1, dimmedOpacity];
  }

  function syncFilterOpacity(
    searchValue: string,
    typeFilterValue: StationTypeFilter,
    importanceFilterValue: StationImportanceFilter,
  ) {
    if (!map || !loaded) return;
    map.setPaintProperty(
      LAYER_ID,
      "circle-opacity",
      makeOpacityExpression(
        DIMMED_FILL_OPACITY,
        searchValue,
        typeFilterValue,
        importanceFilterValue,
      ),
    );
    map.setPaintProperty(
      LAYER_ID,
      "circle-stroke-opacity",
      makeOpacityExpression(
        DIMMED_STROKE_OPACITY,
        searchValue,
        typeFilterValue,
        importanceFilterValue,
      ),
    );
  }

  function setCanvasCursor(pointerActive = false) {
    if (!map) return;
    map.getCanvas().style.cursor =
      isAddingStation || isPlacingStation ? "crosshair" : pointerActive ? "pointer" : "";
  }

  function isVisibleFeatureId(id: unknown): id is string {
    return typeof id === "string" && visibleStationIds.has(id);
  }

  function syncHoverCursor(point?: { x: number; y: number }) {
    if (!map) return;
    if (isAddingStation || isPlacingStation || !point) {
      setCanvasCursor(false);
      return;
    }

    const hoveredFeatureId = map.queryRenderedFeatures([point.x, point.y], {
      layers: [LAYER_ID],
    })[0]?.properties?.id;

    setCanvasCursor(isVisibleFeatureId(hoveredFeatureId));
  }

  function syncMarker() {
    if (!map || !loaded) return;
    marker?.remove();
    marker = null;

    if (!selectedStation?.geo) return;

    const element = document.createElement("div");
    element.className = "size-5 cursor-grab rounded-full border-2 border-white shadow-lg";
    element.style.backgroundColor =
      STATION_TYPE_COLOR[selectedStation.type] ?? STATION_TYPE_COLOR.rail;

    marker = new maplibregl.Marker({
      element,
      draggable: true,
      anchor: "center",
    })
      .setLngLat([selectedStation.geo.lng, selectedStation.geo.lat])
      .addTo(map);

    marker.on("dragend", () => {
      const lngLat = marker?.getLngLat();
      if (!lngLat || !selectedStationId) return;
      onMarkerDragEnd(selectedStationId, roundCoordinate(lngLat.lat), roundCoordinate(lngLat.lng));
    });

    map.flyTo({
      center: [selectedStation.geo.lng, selectedStation.geo.lat],
      zoom: Math.max(map.getZoom(), SELECTED_STATION_ZOOM),
      duration: 500,
    });
  }

  $effect(() => {
    if (!loaded && stations.length === 0 && selectedStationId === null) return;
    syncSource();
    syncMarker();
  });

  $effect(() => {
    syncFilterOpacity(search, typeFilter, importanceFilter);
  });

  $effect(() => {
    setCanvasCursor(false);
  });

  onMount(() => {
    try {
      map = new maplibregl.Map({
        container: container!,
        style: "https://tiles.openfreemap.org/styles/dark",
        center: [12, 50],
        zoom: 4,
        maxPitch: 0,
        minZoom: 1,
        maxZoom: 18,
        attributionControl: false,
      });
    } catch (cause) {
      // WebGL can be unavailable (GPU blocklisted, hardware acceleration off); keep the page usable.
      console.error("Failed to create the station map", cause);
      mapError = cause instanceof Error ? cause.message : String(cause);
      return;
    }
    const observer = new ResizeObserver(() => map?.resize());
    observer.observe(container!);

    map.setMissingStyleImageResolver((id) => {
      if (!map || map.hasImage(id)) return;
      map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) });
    });

    map.on("load", () => {
      if (!map) return;
      map.addSource(SOURCE_ID, { type: "geojson", data: makeGeojson() });
      map.addLayer({
        id: LAYER_ID,
        type: "circle",
        source: SOURCE_ID,
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 4, 10, 6, 15, 8],
          "circle-color": [
            "match",
            ["get", "type"],
            "rail",
            STATION_TYPE_COLOR.rail,
            "metro",
            STATION_TYPE_COLOR.metro,
            "light",
            STATION_TYPE_COLOR.light,
            "freight",
            STATION_TYPE_COLOR.freight,
            STATION_TYPE_COLOR.rail,
          ],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1,
          "circle-opacity": makeOpacityExpression(DIMMED_FILL_OPACITY),
          "circle-stroke-opacity": makeOpacityExpression(DIMMED_STROKE_OPACITY),
        },
      });

      map.on("mousemove", (event) => {
        syncHoverCursor(event.point);
      });
      map.on("mouseout", () => {
        setCanvasCursor(false);
      });

      loaded = true;
      syncFilterOpacity(search, typeFilter, importanceFilter);
      syncMarker();
    });

    map.on("click", (event) => {
      if (!map) return;
      const features = map.queryRenderedFeatures(event.point, {
        layers: [LAYER_ID],
      });
      const id = features[0]?.properties?.id;
      if (isVisibleFeatureId(id) && !isAddingStation && !isPlacingStation) {
        onSelectStation(id);
        return;
      }

      const lat = roundCoordinate(event.lngLat.lat);
      const lng = roundCoordinate(event.lngLat.lng);
      if (isAddingStation) onMapClick(lat, lng);
      else if (isPlacingStation) onSetStationLocation(lat, lng);
    });
    return () => observer.disconnect();
  });

  onDestroy(() => {
    marker?.remove();
    map?.remove();
  });
</script>

<div class="relative h-full w-full">
  <div bind:this={container} class="h-full w-full"></div>

  <div
    class="pointer-events-none absolute bottom-3 left-3 flex flex-col gap-1 rounded-md border border-border bg-card/90 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground shadow-sm backdrop-blur"
  >
    <div class="text-[10px] uppercase tracking-wider text-muted-foreground/70">Legend</div>
    <div class="flex items-center gap-2">
      <span class="size-2 rounded-full" style:background-color={STATION_TYPE_COLOR.rail}></span>
      <span>Rail</span>
    </div>
    <div class="flex items-center gap-2">
      <span class="size-2 rounded-full" style:background-color={STATION_TYPE_COLOR.metro}></span>
      <span>Metro</span>
    </div>
    <div class="flex items-center gap-2">
      <span class="size-2 rounded-full" style:background-color={STATION_TYPE_COLOR.light}></span>
      <span>Light rail</span>
    </div>
    <div class="flex items-center gap-2">
      <span class="size-2 rounded-full" style:background-color={STATION_TYPE_COLOR.freight}></span>
      <span>Freight yard</span>
    </div>
  </div>

  {#if mapError}
    <div class="pointer-events-none absolute inset-0 flex items-center justify-center">
      <div role="alert" class="max-w-sm rounded-md bg-black/75 px-4 py-2 text-sm text-white">
        Map unavailable: {mapError}
      </div>
    </div>
  {:else if isAddingStation || isPlacingStation}
    <div class="pointer-events-none absolute inset-0 flex items-center justify-center">
      <div class="rounded-md bg-black/75 px-4 py-2 text-sm text-white">
        {isAddingStation
          ? "Click on the map to place the new station"
          : "Click on the map to set location"}
      </div>
    </div>
  {/if}
</div>

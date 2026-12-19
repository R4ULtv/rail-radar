"use client";

import { staticAssetUrl } from "@/lib/static-assets";
import * as React from "react";
import {
  BookmarkIcon,
  HistoryIcon,
  ListIcon,
  SearchIcon,
  SearchXIcon,
  TrendingUpIcon,
  XIcon,
  UserIcon,
} from "lucide-react";
import { AnimatePresence, LazyMotion, domAnimation, m } from "motion/react";

import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@repo/ui/components/drawer";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@repo/ui/components/input-group";
import { Skeleton } from "@repo/ui/components/skeleton";
import { Spinner } from "@repo/ui/components/spinner";
import { Kbd } from "@repo/ui/components/kbd";

import { useAnimatedHeight } from "@/hooks/use-animated-height";
import { useDebounce } from "@repo/ui/hooks/use-debounce";
import { useIsMobile } from "@repo/ui/hooks/use-mobile";
import { useSelectedStation } from "@/hooks/use-selected-station";
import { useStationSearch } from "@/hooks/use-station-search";
import { useTrendingStations } from "@/hooks/use-trending-stations";

import { cn } from "@repo/ui/lib/utils";
import { getCountry } from "@repo/data/countries";
import type { Station } from "@repo/data";
import type { OperatorType } from "@repo/data/operators";
import { Button } from "@repo/ui/components/button";
import { useHomeSearch } from "@/hooks/use-home-search";
import { FreightKindMarker, OperatorTypeMarker } from "@/lib/operator-types";
import { AppTicket } from "@/components/app-ticket";

/** The map marker drawn for each station type. */
const markerType = {
  rail: "passenger",
  metro: "metro",
  light: "light-rail",
  freight: "freight",
} as const satisfies Record<Station["type"], OperatorType>;

const StationList = React.memo(function StationList({
  stations,
  onSelect,
  focusedIndex = -1,
  startIndex = 0,
  onFocusIndex,
  counts,
  activationDisabled = false,
}: {
  stations: Station[];
  onSelect: (station: Station) => void;
  focusedIndex?: number;
  startIndex?: number;
  onFocusIndex?: (index: number) => void;
  counts?: Map<string, { visits: number; uniqueVisitors: number }>;
  activationDisabled?: boolean;
}) {
  if (stations.length === 0) return null;

  return (
    <ul role="listbox" className="flex flex-col">
      {stations.map((station, index) => {
        const globalIndex = startIndex + index;
        const isFocused = globalIndex === focusedIndex;
        const stationCounts = counts?.get(station.id);

        return (
          <li
            key={station.id}
            id={`station-option-${station.id}`}
            role="option"
            aria-selected={isFocused}
          >
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onSelect(station)}
              onMouseEnter={() => !activationDisabled && onFocusIndex?.(globalIndex)}
              onMouseLeave={() => !activationDisabled && onFocusIndex?.(-1)}
              disabled={activationDisabled}
              tabIndex={-1}
              className={cn(
                "mx-2 flex w-[calc(100%-1rem)] items-center gap-2 rounded-2xl px-3 py-2.5 text-left text-sm transition-colors duration-100 ease-out disabled:cursor-wait disabled:opacity-60 md:py-2",
                isFocused && "bg-muted",
              )}
            >
              {station.kind ? (
                <FreightKindMarker kind={station.kind} className="size-4" />
              ) : (
                <OperatorTypeMarker type={markerType[station.type]} className="size-4" />
              )}
              <span className="max-w-75 md:max-w-61 truncate">{station.name}</span>
              <img
                src={staticAssetUrl(`/flags/${getCountry(station.id) ?? "xx"}.svg`)}
                alt={getCountry(station.id)?.toUpperCase() ?? ""}
                className="size-3 shrink-0 rounded-full object-cover"
                width={12}
                height={12}
              />
              {stationCounts && (
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums ml-auto flex items-center gap-1">
                  <UserIcon className="size-3.5" />
                  {stationCounts.uniqueVisitors.toLocaleString("en-US")} (
                  {stationCounts.visits.toLocaleString("en-US")})
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
});

function StationSkeletonRow({ children }: { children: React.ReactNode }) {
  return (
    <li className="mx-2 flex w-[calc(100%-1rem)] items-center gap-2 rounded-2xl px-3 py-2.5 md:py-2">
      <Skeleton className="size-4 shrink-0 rounded-md" />
      {children}
      <Skeleton className="size-3 shrink-0 rounded-full" />
    </li>
  );
}

function StationListSkeleton() {
  return (
    <ul aria-hidden="true" className="flex flex-col">
      <StationSkeletonRow>
        <Skeleton className="h-3.5 w-40 rounded-full" />
      </StationSkeletonRow>
      <StationSkeletonRow>
        <Skeleton className="h-3.5 w-28 rounded-full" />
      </StationSkeletonRow>
      <StationSkeletonRow>
        <Skeleton className="h-3.5 w-36 rounded-full" />
      </StationSkeletonRow>
      <StationSkeletonRow>
        <Skeleton className="h-3.5 w-24 rounded-full" />
      </StationSkeletonRow>
      <StationSkeletonRow>
        <Skeleton className="h-3.5 w-32 rounded-full" />
      </StationSkeletonRow>
    </ul>
  );
}

function SearchContent({
  isSearchActive,
  searchResults,
  hasSearchError,
  retrySearch,
  noResults,
  showDefaultLists,
  isUpdatingResults,
  searchActivationDisabled,
  filteredRecentStations,
  savedStations,
  trendingStations,
  trendingCounts,
  handleSelectStation,
  focusedIndex,
  setFocusedIndex,
  limit,
  className,
}: {
  isSearchActive: boolean;
  searchResults: Station[];
  hasSearchError: boolean;
  retrySearch: () => void;
  noResults: boolean;
  showDefaultLists: boolean;
  isUpdatingResults: boolean;
  searchActivationDisabled: boolean;
  filteredRecentStations: Station[];
  savedStations: Station[];
  trendingStations: Station[];
  trendingCounts: Map<string, { visits: number; uniqueVisitors: number }>;
  handleSelectStation: (station: Station) => void;
  focusedIndex: number;
  setFocusedIndex: (index: number) => void;
  limit?: number;
  className?: string;
}) {
  // Keep-previous only helps when there are rows on screen. A prior search that
  // returned nothing leaves us with none, so fall back to skeletons there too —
  // otherwise every branch is false and the panel collapses to height 0.
  const hasKeptResults = searchResults.length > 0;

  return (
    <div
      role="region"
      aria-label="Station search results"
      aria-busy={isUpdatingResults}
      className={className}
    >
      {isUpdatingResults && !hasKeptResults && !hasSearchError && (
        <>
          <div className="px-4 py-2 not-first:mt-1">
            <p className="text-muted-foreground text-sm flex items-center gap-2">
              <ListIcon className="size-3.5" />
              Search Results
            </p>
          </div>
          <StationListSkeleton />
        </>
      )}
      {/* Search Error */}
      {hasSearchError && (
        <div role="alert" className="px-4 py-3 text-sm">
          <p className="font-medium">Unable to search stations</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Check your connection and try again.
          </p>
          <Button type="button" variant="outline" size="sm" className="mt-3" onClick={retrySearch}>
            Try again
          </Button>
        </div>
      )}
      {/* Search Results */}
      {isSearchActive && searchResults.length > 0 && (
        <>
          <div className="px-4 py-2 not-first:mt-1">
            <p className="text-muted-foreground text-sm flex items-center gap-2">
              <ListIcon className="size-3.5" />
              Search Results
            </p>
          </div>
          <StationList
            stations={limit ? searchResults.slice(0, limit) : searchResults}
            onSelect={handleSelectStation}
            focusedIndex={focusedIndex}
            startIndex={0}
            onFocusIndex={setFocusedIndex}
            activationDisabled={searchActivationDisabled}
          />
        </>
      )}
      {/* No Results */}
      {noResults && (
        <div className="px-4 py-3 flex items-center gap-3 text-muted-foreground">
          <SearchXIcon className="size-5 shrink-0" />
          <div className="flex flex-col gap-0.5">
            <p className="text-sm font-medium text-foreground">No stations found</p>
            <p className="text-xs">Try a different search term</p>
          </div>
        </div>
      )}
      {/* Recent Stations */}
      {showDefaultLists && filteredRecentStations.length > 0 && (
        <>
          <div className="px-4 py-2 not-first:mt-1">
            <p className="text-muted-foreground text-sm flex items-center gap-2">
              <HistoryIcon className="size-3.5" />
              Recent Stations
            </p>
          </div>
          <StationList
            stations={filteredRecentStations}
            onSelect={handleSelectStation}
            focusedIndex={focusedIndex}
            startIndex={0}
            onFocusIndex={setFocusedIndex}
          />
        </>
      )}
      {/* Saved Stations */}
      {showDefaultLists && savedStations.length > 0 && (
        <>
          <div className="px-4 py-2 not-first:mt-1">
            <p className="text-muted-foreground text-sm flex items-center gap-2">
              <BookmarkIcon className="size-3.5" />
              Saved Stations
            </p>
          </div>
          <StationList
            stations={savedStations}
            onSelect={handleSelectStation}
            focusedIndex={focusedIndex}
            startIndex={filteredRecentStations.length}
            onFocusIndex={setFocusedIndex}
          />
        </>
      )}
      {/* Trending Stations */}
      {showDefaultLists && trendingStations.length > 0 && (
        <>
          <div className="px-4 py-2 not-first:mt-1">
            <p className="text-muted-foreground text-sm flex items-center gap-2">
              <TrendingUpIcon className="size-3.5" />
              Popular Stations (7-day trending)
            </p>
          </div>
          <StationList
            stations={trendingStations}
            onSelect={handleSelectStation}
            focusedIndex={focusedIndex}
            startIndex={filteredRecentStations.length + savedStations.length}
            onFocusIndex={setFocusedIndex}
            counts={trendingCounts}
          />
        </>
      )}
      {showDefaultLists && (
        <>
          {/* In the drawer, this pushes the ticket to the bottom when the lists are short. */}
          <div aria-hidden="true" className="grow" />
          <AppTicket layout="compact" className="mx-4 mt-4 mb-2" />
        </>
      )}
      <div role="status" aria-live="polite" className="sr-only">
        {isUpdatingResults ? (hasKeptResults ? "Updating results" : "Searching stations") : ""}
      </div>
    </div>
  );
}

export function Search() {
  const isMobile = useIsMobile();
  const { selectedStation, selectStation, savedStations, recentStations } = useSelectedStation();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const { search, setSearch } = useHomeSearch();
  const urlQuery = search.q ?? "";
  const initialUrlQueryRef = React.useRef(urlQuery);
  const setUrlQuery = React.useCallback(
    (value: string | null) => setSearch({ q: value }),
    [setSearch],
  );
  // Local state for responsive input, initialized from URL for shareability
  const [query, setQuery] = React.useState(urlQuery);
  const trimmedQuery = query.trim();
  const debouncedQuery = useDebounce(trimmedQuery, 250);
  const hasMinimumSearchLength = trimmedQuery.length >= 2;
  const searchQuery = debouncedQuery.length >= 2 ? debouncedQuery : null;

  // Sync debounced query to URL
  React.useEffect(() => {
    void setUrlQuery(debouncedQuery || null);
  }, [debouncedQuery, setUrlQuery]);
  const [focus, setFocus] = React.useState({ listKey: "", index: -1 });
  const [isDrawerOpen, setIsDrawerOpen] = React.useState(() => isMobile && query.length > 0);
  const initialDrawerOpenConsideredRef = React.useRef(false);

  React.useEffect(() => {
    if (initialDrawerOpenConsideredRef.current || !isMobile) return;

    initialDrawerOpenConsideredRef.current = true;
    if (initialUrlQueryRef.current.trim().length > 0) {
      setIsDrawerOpen(true);
    }
  }, [isMobile]);

  // Fetch search results
  const {
    stations: searchResultsRaw,
    displayedQuery,
    isPlaceholderData,
    isFetching,
    error: searchError,
    retry: retrySearch,
  } = useStationSearch(searchQuery);
  const searchResults = searchResultsRaw;

  // Fetch trending stations
  const { data: trendingData } = useTrendingStations("week");

  const { trendingStations, trendingCounts } = React.useMemo(() => {
    if (!trendingData?.stations) {
      return {
        trendingStations: [] as Station[],
        trendingCounts: new Map<string, { visits: number; uniqueVisitors: number }>(),
      };
    }
    const stations: Station[] = trendingData.stations.map((s) => ({
      id: s.stationId,
      name: s.stationName,
      type: s.type,
      importance: s.importance,
      geo: s.geo ?? undefined,
    }));
    const counts = new Map(
      trendingData.stations.map((s) => [
        s.stationId,
        { visits: s.visits, uniqueVisitors: s.uniqueVisitors },
      ]),
    );
    return { trendingStations: stations, trendingCounts: counts };
  }, [trendingData]);

  const isSearchActive = trimmedQuery.length > 0;
  const isSearchResultsActive = isSearchActive && hasMinimumSearchLength;
  const isCurrentResult =
    hasMinimumSearchLength &&
    trimmedQuery === debouncedQuery &&
    displayedQuery === trimmedQuery &&
    !isPlaceholderData;
  const hasSearchError =
    hasMinimumSearchLength && trimmedQuery === debouncedQuery && searchError != null;
  const canActivateSearchResults = isCurrentResult && !hasSearchError;
  const isUpdatingResults = hasMinimumSearchLength && !isCurrentResult && !hasSearchError;
  const noResults = canActivateSearchResults && searchResults.length === 0;
  const showDefaultLists = !hasMinimumSearchLength || noResults;
  const searchActivationDisabled =
    hasMinimumSearchLength && !noResults && !canActivateSearchResults;
  const showSearchSpinner = isUpdatingResults || isFetching;

  const { contentRef: cardContentRef, height: cardHeight } = useAnimatedHeight();

  const handleSelectStation = React.useCallback(
    (station: Station) => {
      if (searchActivationDisabled) return;

      selectStation(station);
      setFocus({ listKey: "", index: -1 });
      if (isMobile) {
        setIsDrawerOpen(false);
        setQuery("");
      } else {
        inputRef.current?.blur();
        setQuery("");
      }
    },
    [selectStation, isMobile, searchActivationDisabled],
  );

  // Filter recent stations to exclude those already in saved stations.
  const filteredRecentStations = React.useMemo(() => {
    const savedIds = new Set(savedStations.map((s) => s.id));
    return recentStations.filter((s) => !savedIds.has(s.id));
  }, [recentStations, savedStations]);

  const visibleStations = React.useMemo(() => {
    if (canActivateSearchResults && searchResults.length > 0) {
      return searchResults.slice(0, 10);
    }
    if (!hasMinimumSearchLength || noResults) {
      return [...filteredRecentStations, ...savedStations, ...trendingStations];
    }
    return [];
  }, [
    canActivateSearchResults,
    searchResults,
    filteredRecentStations,
    savedStations,
    noResults,
    trendingStations,
    hasMinimumSearchLength,
  ]);

  const listKey = JSON.stringify([
    trimmedQuery,
    displayedQuery,
    visibleStations.map((station) => station.id),
  ]);
  const focusedIndex =
    focus.listKey === listKey && focus.index >= 0 && focus.index < visibleStations.length
      ? focus.index
      : -1;
  const setFocusedIndex = React.useCallback(
    (index: number) => setFocus({ listKey, index }),
    [listKey],
  );
  const handleQueryChange = React.useCallback((value: string) => {
    setQuery(value);
    setFocus({ listKey: "", index: -1 });
  }, []);

  const handleKeyDown = React.useEffectEvent((e: KeyboardEvent) => {
    // Cmd/Ctrl+K to toggle focus
    if ((e.metaKey || e.ctrlKey) && e.key === "k") {
      e.preventDefault();
      if (document.activeElement === inputRef.current) {
        inputRef.current?.blur();
      } else {
        inputRef.current?.focus();
      }
      return;
    }

    // Escape to blur
    if (e.key === "Escape" && document.activeElement === inputRef.current) {
      inputRef.current?.blur();
      return;
    }

    // Arrow/Enter navigation only when input is focused
    if (document.activeElement !== inputRef.current) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setFocus((previousFocus) => {
        if (visibleStations.length === 0) return { listKey, index: -1 };
        const currentIndex = previousFocus.listKey === listKey ? previousFocus.index : -1;
        return {
          listKey,
          index: Math.min(currentIndex + 1, visibleStations.length - 1),
        };
      });
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      setFocus((previousFocus) => {
        if (visibleStations.length === 0) return { listKey, index: -1 };
        const currentIndex = previousFocus.listKey === listKey ? previousFocus.index : -1;
        return { listKey, index: currentIndex > 0 ? currentIndex - 1 : 0 };
      });
      return;
    }

    if (e.key === "Enter") {
      e.preventDefault();
      const station = visibleStations[focusedIndex];
      if (station) {
        handleSelectStation(station);
      }
    }
  });

  React.useEffect(() => {
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  React.useEffect(() => {
    if (isMobile && isDrawerOpen) {
      inputRef.current?.focus();
    }
  }, [isMobile, isDrawerOpen]);

  const searchContentProps = {
    isSearchActive: isSearchResultsActive,
    searchResults,
    hasSearchError,
    retrySearch,
    noResults,
    showDefaultLists,
    isUpdatingResults,
    searchActivationDisabled,
    filteredRecentStations,
    savedStations,
    trendingStations,
    trendingCounts,
    handleSelectStation,
    focusedIndex,
    setFocusedIndex,
  };

  // Mobile view - trigger input + full-screen drawer
  if (isMobile) {
    return (
      <LazyMotion features={domAnimation}>
        <div data-map-search="" className="absolute z-50 top-4 right-4 left-4 font-sans">
          <Button
            type="button"
            size="lg"
            variant="outline"
            onClick={() => setIsDrawerOpen(true)}
            aria-label="Search stations"
            className="w-full justify-start bg-card text-muted-foreground hover:bg-card dark:bg-card dark:hover:bg-card"
          >
            <SearchIcon className="text-muted-foreground" />
            <span className="flex-1 text-left">Search…</span>
            {savedStations.length > 0 && (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
                {savedStations.length}
                <BookmarkIcon className="size-3.5" />
              </span>
            )}
          </Button>
        </div>

        {/* Full-screen search drawer */}
        <Drawer open={isDrawerOpen} onOpenChange={setIsDrawerOpen} showSwipeHandle>
          <DrawerContent className="h-full data-[swipe-direction=down]:max-h-svh -mx-px outline-none bg-card [&>[data-slot=drawer-swipe-handle]]:mt-2 data-[swipe-direction=down]:my-0 data-[swipe-direction=down]:rounded-none data-[swipe-direction=down]:border-t-0">
            <DrawerHeader className="pb-0">
              <DrawerTitle className="sr-only">Search Stations</DrawerTitle>
              <DrawerDescription className="sr-only">
                Search and select a train station from the list
              </DrawerDescription>
              <InputGroup className="h-10">
                <InputGroupInput
                  ref={inputRef}
                  placeholder="Search..."
                  value={query}
                  onChange={(e) => handleQueryChange(e.target.value)}
                  name="search"
                  autoComplete="off"
                  aria-label="Search stations"
                />
                <InputGroupAddon>
                  {showSearchSpinner ? <Spinner /> : <SearchIcon />}
                </InputGroupAddon>
                <AnimatePresence>
                  {isSearchActive && (
                    <m.div
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      transition={{ duration: 0.15, ease: [0.23, 1, 0.32, 1] }}
                    >
                      <InputGroupAddon align="inline-end">
                        <InputGroupButton
                          aria-label="Clear search"
                          title="Clear search"
                          size="icon-xs"
                          onClick={() => handleQueryChange("")}
                        >
                          <XIcon />
                        </InputGroupButton>
                      </InputGroupAddon>
                    </m.div>
                  )}
                </AnimatePresence>
              </InputGroup>
            </DrawerHeader>

            <div className="flex flex-1 flex-col overflow-auto pt-2 pb-2">
              <SearchContent {...searchContentProps} className="flex grow flex-col" />
            </div>
          </DrawerContent>
        </Drawer>
      </LazyMotion>
    );
  }

  // Desktop view - floating card with dropdown
  return (
    <LazyMotion features={domAnimation}>
      <div
        data-map-search=""
        className={cn(
          "absolute z-50 top-4 left-4 flex flex-col gap-2 md:w-80 w-[calc(100svw-32px)] pointer-events-none font-sans",
          // Leave a column for the map controls between search and the station panel.
          selectedStation && "md:max-w-[calc(100%-29.5rem)]",
        )}
      >
        <InputGroup className="pointer-events-auto h-9 bg-card shadow-md dark:bg-card">
          <InputGroupInput
            ref={inputRef}
            placeholder="Search..."
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
            onBlur={() => setFocus({ listKey: "", index: -1 })}
            name="search"
            autoComplete="off"
            role="combobox"
            aria-label="Search..."
            aria-expanded={visibleStations.length > 0}
            aria-haspopup="listbox"
            aria-controls="station-listbox"
            aria-activedescendant={
              focusedIndex >= 0 && visibleStations[focusedIndex]
                ? `station-option-${visibleStations[focusedIndex].id}`
                : undefined
            }
          />
          <InputGroupAddon>{showSearchSpinner ? <Spinner /> : <SearchIcon />}</InputGroupAddon>
          {isSearchActive ? (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                aria-label="Clear search"
                title="Clear search"
                size="icon-xs"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleQueryChange("")}
              >
                <XIcon />
              </InputGroupButton>
            </InputGroupAddon>
          ) : (
            <InputGroupAddon align="inline-end">
              <Kbd>⌘K</Kbd>
            </InputGroupAddon>
          )}
        </InputGroup>
        <m.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15, ease: [0.23, 1, 0.32, 1] }}
          style={{ height: cardHeight }}
          className="pointer-events-auto overflow-hidden rounded-3xl"
        >
          <div
            ref={cardContentRef}
            className="flex flex-col rounded-3xl bg-card py-2 text-card-foreground shadow-md ring-1 ring-foreground/5 dark:ring-foreground/10"
          >
            <div>
              <SearchContent {...searchContentProps} limit={10} />
            </div>
          </div>
        </m.div>
      </div>
    </LazyMotion>
  );
}

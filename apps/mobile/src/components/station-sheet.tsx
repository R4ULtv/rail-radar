import { getCountry } from "@repo/data/countries";
import { getStationLines } from "@repo/data/lines";
import type { Station, Train } from "@repo/data/types";
import BottomSheet, {
  BottomSheetFlatList,
  BottomSheetView,
  useBottomSheetInternal,
  type BottomSheetFlatListMethods,
} from "@gorhom/bottom-sheet";
import { LinearGradient } from "expo-linear-gradient";
import { Button } from "heroui-native/button";
import { useThemeColor } from "heroui-native/hooks";
import { PressableFeedback } from "heroui-native/pressable-feedback";
import { Tabs } from "heroui-native/tabs";
import ArrowDownLeft from "lucide-react-native/icons/arrow-down-left";
import ArrowUpRight from "lucide-react-native/icons/arrow-up-right";
import Bookmark from "lucide-react-native/icons/bookmark";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import CircleAlert from "lucide-react-native/icons/circle-alert";
import CloudOff from "lucide-react-native/icons/cloud-off";
import CornerUpRight from "lucide-react-native/icons/corner-up-right";
import Megaphone from "lucide-react-native/icons/megaphone";
import RefreshCw from "lucide-react-native/icons/refresh-cw";
import Share from "lucide-react-native/icons/share";
import Share2 from "lucide-react-native/icons/share-2";
import TriangleAlert from "lucide-react-native/icons/triangle-alert";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type Ref,
} from "react";
import {
  BackHandler,
  Linking,
  Platform,
  Share as NativeShare,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type FlatList,
  type ListRenderItemInfo,
} from "react-native";
// Gesture handler's, so it settles horizontal drags with the sheet's own pan gesture on Android.
import { ScrollView } from "react-native-gesture-handler";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  type AnimatedRef,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CountryFlag } from "@/components/country-flag";
import { useSnowCap } from "@/components/holiday/snow-cap";
import {
  NearbyIcon,
  useSheetBottomInset,
  useSheetTopInset,
  type SheetCloseAction,
  type SheetPosition,
} from "@/components/map-controls";
import { ErrorBoundary } from "@/components/error-boundary";
import {
  PinnedSheetHeader,
  sheetBackgroundStyle,
  SheetHeader,
  SheetHeaderFade,
  transparent,
  useSheetScrollOffset,
} from "@/components/sheet-header";
import { StationDetails } from "@/components/station-details";
import { StatusMessage } from "@/components/status-message";
import { TrainRow, TrainRowSeparator, TrainRowSkeleton, trainKey } from "@/components/train-row";
import { useStationBoard, type BoardType } from "@/hooks/use-station-board";
import { useBoardType } from "@/hooks/use-board-type";
import { useSavedStations } from "@/hooks/use-stored-stations";
import { distanceKm, formatDistance } from "@/lib/distance";
import { haptics } from "@/lib/haptics";
import { serviceStatusUrl, stationUrl } from "@/lib/links";
import { splitStationName, type Line } from "@/lib/lines";
import type { NearbyStation } from "@/lib/stations";
import { getStationWarning } from "@/lib/station-warnings";
import type { UserLocation } from "@/lib/user-location";

const handleHeight = 24;
// Before the sheet has measured itself: the header, the tabs and one train.
const defaultStationPeekHeight = 300;
// The step between the peek and the fully open sheet, as a share of the screen.
export const middleStep = 0.6;

/** Where the station sheet rests: its peek, the step in between, or as tall as it goes. */
export type StationSheetStep = "peek" | "middle" | "top";
// How much further the content has to go for that step to be worth a stop.
const minStepGap = 80;
// Long boards are cut short so the station details below them stay in reach.
const collapsedTrainCount = 10;
// Between the tabs and the board, the same as between the actions and the tabs. It's still more
// than the header fade's gap.
const boardTopSpacing = 12;
const stationTypeLabels: Record<Station["type"], string> = {
  rail: "Train station",
  metro: "Metro station",
  light: "Light rail stop",
  freight: "Freight yard",
};
// Before the city, "Metro · Milano", which already says it's a stop there.
const shortStationTypeLabels: Record<Station["type"], string> = {
  ...stationTypeLabels,
  metro: "Metro",
  light: "Light rail",
};

function formatUpdated(secondsAgo: number) {
  if (secondsAgo < 5) return "Updated just now";
  if (secondsAgo < 60) return `Updated ${secondsAgo}s ago`;
  return `Updated ${Math.floor(secondsAgo / 60)} min ago`;
}

/** "Updated 12s ago", ticking every second while the sheet is open. */
function useUpdatedLabel(
  timestamp: string | undefined,
  hasError: boolean,
  isOnline: boolean,
  isOpen: boolean,
) {
  const [, tick] = useReducer((count: number) => count + 1, 0);

  useEffect(() => {
    if (!timestamp || !isOpen) return;
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [timestamp, isOpen]);

  if (!timestamp)
    return hasError ? (isOnline ? "Live trains unavailable" : "Offline") : "Updating…";
  const secondsAgo = Math.max(0, Math.floor((Date.now() - new Date(timestamp).getTime()) / 1000));
  return formatUpdated(secondsAgo);
}

interface StationSubtitleProps {
  station: Station;
  /** When the board was updated; only for train stations. */
  timestamp: string | undefined;
  hasError: boolean;
  isOnline: boolean;
  /** The label only ticks while the sheet is open. */
  isOpen: boolean;
  userLocation: UserLocation | null;
  /** The city a stop's name was shortened by, "Milano" for "Loreto (Milano)". */
  place: string | null;
}

// Its own component, so the label's every-second tick only re-renders this line.
function StationSubtitle({
  station,
  timestamp,
  hasError,
  isOnline,
  isOpen,
  userLocation,
  place,
}: StationSubtitleProps) {
  const updatedLabel = useUpdatedLabel(timestamp, hasError, isOnline, isOpen);
  const distance =
    userLocation && station.geo ? formatDistance(distanceKm(userLocation, station.geo)) : null;
  const subtitle = [
    station.type === "rail"
      ? updatedLabel
      : (place ? shortStationTypeLabels : stationTypeLabels)[station.type],
    place,
    distance,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <View className="mt-1 flex-row items-center gap-1.5">
      <CountryFlag stationId={station.id} />
      <Text className="text-sm text-muted" numberOfLines={1} style={styles.tabularNums}>
        {subtitle}
      </Text>
    </View>
  );
}

function directionsUrl({ lat, lng }: NonNullable<Station["geo"]>) {
  return Platform.OS === "ios"
    ? `https://maps.apple.com/?daddr=${lat},${lng}`
    : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

const QuickActions = memo(function QuickActions({ station }: { station: Station }) {
  const [foregroundColor, accentColor] = useThemeColor(["default-foreground", "accent"]);
  const { isSaved, toggleSaved } = useSavedStations();
  const saved = isSaved(station.id);
  const ShareIcon = Platform.OS === "ios" ? Share : Share2;

  function toggleSavedStation() {
    if (saved) haptics.toggleOff();
    else haptics.toggleOn();
    toggleSaved(station);
  }

  function share() {
    haptics.tap();
    const url = stationUrl(station.id);
    // iOS shares the link on its own; Android only shares the message.
    void NativeShare.share(
      Platform.OS === "ios"
        ? { url, message: `${station.name} on Rail Radar` }
        : { message: `${station.name} on Rail Radar\n${url}`, title: station.name },
    ).catch(() => {});
  }

  return (
    <View className="mt-3 flex-row gap-2">
      {/* Stops can be saved too, for their lines and to find them again. */}
      <Button
        accessibilityLabel={saved ? "Remove from saved stations" : "Save station"}
        accessibilityState={{ selected: saved }}
        className="flex-1"
        isDisabled={!station.geo}
        size="sm"
        variant={saved ? "secondary" : "tertiary"}
        onPress={toggleSavedStation}
      >
        <Bookmark
          size={16}
          color={saved ? accentColor : foregroundColor}
          fill={saved ? accentColor : "none"}
        />
        <Button.Label>{saved ? "Saved" : "Save"}</Button.Label>
      </Button>
      {station.geo ? (
        <Button
          className="flex-1"
          size="sm"
          variant="tertiary"
          onPress={() => {
            haptics.tap();
            void Linking.openURL(directionsUrl(station.geo!));
          }}
        >
          <CornerUpRight size={16} color={foregroundColor} />
          <Button.Label>Directions</Button.Label>
        </Button>
      ) : null}
      {/* The website has pages for train stations only, and opens other stops on its map. Either
          way, the link opens the stop in the app where it's installed. */}
      <Button className="flex-1" size="sm" variant="tertiary" onPress={share}>
        <ShareIcon size={16} color={foregroundColor} />
        <Button.Label>Share</Button.Label>
      </Button>
    </View>
  );
});

const BoardTabs = memo(function BoardTabs({
  type,
  arrivalsSupported,
  onChange,
}: {
  type: BoardType;
  arrivalsSupported: boolean;
  onChange: (type: BoardType) => void;
}) {
  const [foregroundColor, mutedColor] = useThemeColor(["foreground", "muted"]);
  const tabs = [
    { value: "departures", label: "Departures", icon: ArrowUpRight, isDisabled: false },
    { value: "arrivals", label: "Arrivals", icon: ArrowDownLeft, isDisabled: !arrivalsSupported },
  ] as const;

  return (
    <Tabs value={type} onValueChange={(value) => onChange(value as BoardType)} variant="primary">
      <Tabs.List className="w-full">
        <Tabs.Indicator />
        {tabs.map(({ value, label, icon: Icon, isDisabled }) => (
          <Tabs.Trigger
            key={value}
            value={value}
            isDisabled={isDisabled}
            className="flex-1 gap-1.5"
          >
            {({ isSelected }) => (
              <>
                <Icon size={16} color={isSelected ? foregroundColor : mutedColor} />
                <Tabs.Label>{label}</Tabs.Label>
              </>
            )}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
    </Tabs>
  );
});

/** The station's notice from the live board: two lines until it's pressed. */
function StationInfo({ info }: { info: string }) {
  const [foregroundColor, mutedColor] = useThemeColor(["default-foreground", "muted"]);
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityState={{ expanded: isExpanded }}
      accessibilityHint={isExpanded ? "Shows less" : "Shows the whole notice"}
      className="mx-4 mb-2 flex-row items-start gap-2 rounded-2xl bg-default px-3 py-2.5"
      onPress={() => {
        haptics.selection();
        setIsExpanded((current) => !current);
      }}
    >
      <View style={styles.noticeIcon}>
        <Megaphone size={16} color={mutedColor} />
      </View>
      {/* Two lines, so a notice says what it's about before it's opened. */}
      <Text className="flex-1 text-sm leading-5 text-muted" numberOfLines={isExpanded ? 0 : 2}>
        {info}
      </Text>
      <View style={[styles.noticeIcon, isExpanded && styles.chevronUp]}>
        <ChevronDown size={16} color={foregroundColor} />
      </View>
    </PressableFeedback>
  );
}

function Notice({
  icon,
  children,
  isWarning = false,
  className = "",
}: {
  icon: ReactNode;
  children: ReactNode;
  isWarning?: boolean;
  className?: string;
}) {
  return (
    <View
      className={`mx-4 flex-row items-start gap-2 rounded-2xl px-3 py-2.5 ${isWarning ? "bg-warning-soft" : "bg-default"} ${className}`}
    >
      <View style={styles.noticeIcon}>{icon}</View>
      <Text
        className={`flex-1 text-sm leading-5 ${isWarning ? "text-warning-soft-foreground" : "text-muted"}`}
      >
        {children}
      </Text>
    </View>
  );
}

/** Above a board that couldn't be refreshed, whose trains are the last ones received. */
function StaleBoardNotice({ isOnline, onRetry }: { isOnline: boolean; onRetry: () => void }) {
  const [foregroundColor, mutedColor] = useThemeColor(["default-foreground", "muted"]);

  // Offline, the board refreshes by itself once the connection is back.
  if (!isOnline) {
    return (
      <Notice icon={<CloudOff size={16} color={mutedColor} />} className="mb-2">
        You're offline. Showing the last received data.
      </Notice>
    );
  }
  const openServiceStatus = () => void Linking.openURL(serviceStatusUrl);
  // Screen readers treat the notice as one button, so the link is offered as an action on it.
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityHint="Loads the live trains again"
      accessibilityActions={[
        { name: "activate" },
        { name: "serviceStatus", label: "Check service status" },
      ]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "serviceStatus") openServiceStatus();
        else onRetry();
      }}
      className="mx-4 mb-2 flex-row items-start gap-2 rounded-2xl bg-default px-3 py-2.5"
      onPress={onRetry}
    >
      <View style={styles.noticeIcon}>
        <CircleAlert size={16} color={mutedColor} />
      </View>
      <Text className="flex-1 text-sm leading-5 text-muted">
        Live updates are unavailable. Showing the last received data.{" "}
        <Text className="text-foreground underline" onPress={openServiceStatus}>
          Check service status
        </Text>
      </Text>
      <View style={styles.noticeIcon}>
        <RefreshCw size={16} color={foregroundColor} />
      </View>
    </PressableFeedback>
  );
}

interface LiveBoardProps {
  board: ReturnType<typeof useStationBoard>;
  type: BoardType;
  warning: string | null;
  /** Where the first train (or what's shown in its place) ends: the sheet peeks down to it. */
  onFirstItemBottomChange: (bottom: number) => void;
  isRail: boolean;
  scrollRef: AnimatedRef<FlatList<BoardTrain>>;
  headerHeight: number;
  bottomInset: number;
  onContentHeightChange: (height: number) => void;
  children: ReactNode;
}

interface BoardTrain {
  key: string;
  train: Train;
}

const noBoardTrains: BoardTrain[] = [];

function boardTrainKey(item: BoardTrain) {
  return item.key;
}

const LiveBoard = memo(function LiveBoard({
  board,
  type,
  warning,
  onFirstItemBottomChange,
  isRail,
  scrollRef,
  headerHeight,
  bottomInset,
  onContentHeightChange,
  children,
}: LiveBoardProps) {
  const [foregroundColor, warningColor] = useThemeColor(["default-foreground", "warning"]);
  const [display, setDisplay] = useState({
    type,
    showAll: false,
    expandedTrain: null as string | null,
  });
  // A new tab starts compact, while the scrollable and station details stay mounted.
  if (display.type !== type) {
    setDisplay({ type, showAll: false, expandedTrain: null });
  }
  const showAll = display.type === type && display.showAll;
  const expandedTrain = display.type === type ? display.expandedTrain : null;
  const { error, isOnline, retry } = board;
  const data = isRail ? board.data : null;

  // One train's info at a time, so the board stays compact.
  const toggleTrain = useCallback(
    (key: string) =>
      setDisplay((current) => ({
        ...current,
        expandedTrain: current.expandedTrain === key ? null : key,
      })),
    [],
  );

  const trains = useMemo(() => {
    if (!data) return noBoardTrains;
    const visible = showAll ? data.trains : data.trains.slice(0, collapsedTrainCount);
    const keyCounts = new Map<string, number>();
    return visible.map((train) => {
      const key = trainKey(train);
      const occurrence = keyCounts.get(key) ?? 0;
      keyCounts.set(key, occurrence + 1);
      return { key: occurrence ? `${key}-${occurrence}` : key, train };
    });
  }, [data, showAll]);

  // Some sources never send platforms (Ireland and France for now): a column of question marks
  // would say nothing, so the board leaves it out until a train has one.
  const showPlatform = data?.trains.some((train) => train.platform) ?? false;

  const measurementKey = `${type}:${data ? (trains.length > 0 ? "trains" : "empty") : error ? "error" : "loading"}`;
  const [introLayout, setIntroLayout] = useState<{ key: string; height: number } | null>(null);
  const [firstLayout, setFirstLayout] = useState<{ key: string; bottom: number } | null>(null);
  const onIntroLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { y, height: markerHeight } = event.nativeEvent.layout;
      const height = y + markerHeight;
      setIntroLayout((current) =>
        current?.key === measurementKey && Math.abs(current.height - height) < 1
          ? current
          : { key: measurementKey, height },
      );
    },
    [measurementKey],
  );
  const onFirstItemLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { y, height } = event.nativeEvent.layout;
      const bottom = y + height;
      setFirstLayout((current) =>
        current?.key === measurementKey && Math.abs(current.bottom - bottom) < 1
          ? current
          : { key: measurementKey, bottom },
      );
    },
    [measurementKey],
  );

  useEffect(() => {
    // Both measurements must belong to the same tab and loading/loaded state. Waiting for
    // them avoids freezing the peek at a skeleton's height while the board is arriving.
    if (!isRail || introLayout?.key !== measurementKey || firstLayout?.key !== measurementKey) {
      return;
    }
    onFirstItemBottomChange(introLayout.height + firstLayout.bottom);
  }, [isRail, introLayout, firstLayout, measurementKey, onFirstItemBottomChange]);

  const notices = data ? (
    <>
      {data.info && trains.length > 0 ? <StationInfo key={type} info={data.info} /> : null}
      {error ? <StaleBoardNotice isOnline={isOnline} onRetry={retry} /> : null}
    </>
  ) : null;

  const renderTrain = useCallback(
    ({ item, index }: ListRenderItemInfo<BoardTrain>) => (
      <View key={index === 0 ? measurementKey : undefined}>
        {index > 0 ? <TrainRowSeparator /> : null}
        <TrainRow
          train={item.train}
          type={type}
          isExpanded={expandedTrain === trainKey(item.train)}
          onToggle={toggleTrain}
          onLayout={index === 0 ? onFirstItemLayout : undefined}
          showPlatform={showPlatform}
        />
      </View>
    ),
    [type, expandedTrain, toggleTrain, onFirstItemLayout, measurementKey, showPlatform],
  );

  let emptyContent: ReactNode = null;
  if (isRail && !data) {
    if (error) {
      // Offline, the board reloads by itself once the connection is back.
      emptyContent = isOnline ? (
        <StatusMessage
          icon={CircleAlert}
          title="Unable to load live trains"
          description={error.message ?? "Check your connection and try again."}
          onRetry={retry}
          showServiceStatus
          onLayout={onFirstItemLayout}
        />
      ) : (
        <StatusMessage
          icon={CloudOff}
          title="You're offline"
          description="Live trains will load once you're back online."
          onLayout={onFirstItemLayout}
        />
      );
    } else {
      emptyContent = (
        <View>
          <TrainRowSkeleton onLayout={onFirstItemLayout} />
          <TrainRowSeparator />
          <TrainRowSkeleton />
          <TrainRowSeparator />
          <TrainRowSkeleton />
        </View>
      );
    }
  } else if (data && trains.length === 0) {
    emptyContent = (
      <View>
        <Text className="px-4 py-8 text-center text-sm text-muted" onLayout={onFirstItemLayout}>
          {data.info ||
            (error
              ? `No ${type} were listed in the last received update.`
              : `No ${type} scheduled`)}
        </Text>
      </View>
    );
  }
  const hiddenCount = (data?.trains.length ?? 0) - collapsedTrainCount;

  return (
    <BottomSheetFlatList
      // Gorhom forwards the RN FlatList instance; its declared ref exposes only list methods.
      ref={scrollRef as Ref<BottomSheetFlatListMethods>}
      data={trains}
      keyExtractor={boardTrainKey}
      renderItem={renderTrain}
      initialNumToRender={8}
      maxToRenderPerBatch={4}
      windowSize={3}
      removeClippedSubviews={false}
      contentContainerStyle={{
        paddingTop: headerHeight + (isRail ? boardTopSpacing : 0),
        paddingBottom: bottomInset,
      }}
      scrollIndicatorInsets={{ top: headerHeight }}
      onContentSizeChange={(_, height) => onContentHeightChange(height)}
      ListHeaderComponent={
        <View>
          {/* A refresh removing the first train must not remount or collapse its notice. */}
          {notices}
          {/* A zero-height marker measures where the notices end, even if a new board has
              the same header height. Only this marker remounts as loading/loaded changes. */}
          <View key={measurementKey} collapsable={false} onLayout={onIntroLayout} />
          {emptyContent}
        </View>
      }
      ListFooterComponent={
        <View>
          {hiddenCount > 0 && data ? (
            <Button
              className="mx-4 mt-3"
              size="sm"
              variant="tertiary"
              onPress={() => {
                haptics.tap();
                setDisplay((current) => ({ ...current, showAll: !current.showAll }));
              }}
            >
              <Button.Label>
                {showAll ? "Show fewer" : `Show all ${data.trains.length} ${type}`}
              </Button.Label>
              <View style={showAll ? styles.chevronUp : undefined}>
                <ChevronDown size={16} color={foregroundColor} />
              </View>
            </Button>
          ) : null}
          {isRail && warning && data ? (
            <Notice
              className="mt-3"
              isWarning
              icon={<TriangleAlert size={16} color={warningColor} />}
            >
              {warning}
            </Notice>
          ) : null}
          {children}
        </View>
      }
    />
  );
});

// Wide enough to cover most of a chip's padding, so a cut-off chip clearly goes on.
const edgeFadeWidth = 28;

/** Fades the nearby chips out at an edge they continue past. */
function EdgeFade({ side, isVisible }: { side: "left" | "right"; isVisible: boolean }) {
  const color = useThemeColor("surface");
  return (
    <View
      pointerEvents="none"
      style={[
        styles.edgeFade,
        side === "left" ? styles.edgeFadeLeft : styles.edgeFadeRight,
        { opacity: isVisible ? 1 : 0 },
      ]}
    >
      <LinearGradient
        colors={[transparent(color), color]}
        start={{ x: side === "left" ? 1 : 0, y: 0 }}
        end={{ x: side === "left" ? 0 : 1, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

/**
 * The closest train stations, from the nearby button, to switch between their boards. They stay in
 * the same order while switching, and location updates don't reorder them. The button's icon leads
 * the row, and its edges fade where there are more stations to scroll to.
 */
function NearbySwitcher({
  stations,
  selectedId,
  onSelect,
}: {
  stations: NearbyStation[];
  selectedId: string;
  onSelect: (station: Station) => void;
}) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);
  const [scrollX, setScrollX] = useState(0);
  const canScrollLeft = scrollX > 1;
  const canScrollRight = scrollX + viewportWidth < contentWidth - 1;

  return (
    <View className="mt-3 flex-row items-center">
      <View className="me-2.5" importantForAccessibility="no" accessibilityElementsHidden>
        <NearbyIcon size={22} />
      </View>
      {/* Out to the sheet's edge, so the chips scroll under it instead of stopping short. */}
      <View className="-me-4 flex-1">
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityRole="tablist"
          accessibilityLabel="Nearest train stations"
          contentContainerStyle={styles.nearbyChips}
          scrollEventThrottle={16}
          onLayout={(event) => setViewportWidth(event.nativeEvent.layout.width)}
          onContentSizeChange={(width) => setContentWidth(width)}
          onScroll={(event) => {
            const x = event.nativeEvent.contentOffset.x;
            // Only the fades depend on it, so it's only kept when one of them changes.
            setScrollX((current) =>
              current > 1 === x > 1 &&
              current + viewportWidth < contentWidth - 1 === x + viewportWidth < contentWidth - 1
                ? current
                : x,
            );
          }}
        >
          {stations.map((station) => {
            const isSelected = station.id === selectedId;
            return (
              <PressableFeedback
                key={station.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={`${station.name}, ${formatDistance(station.distance)} away`}
                className={`h-9 flex-row items-center gap-1.5 rounded-full px-3.5 ${isSelected ? "bg-accent-soft" : "bg-default"}`}
                // The sheet opens again for each station, so a station further along is scrolled
                // to, with some of the one before it still showing.
                onLayout={
                  isSelected
                    ? (event: LayoutChangeEvent) => {
                        const x = Math.max(0, event.nativeEvent.layout.x - edgeFadeWidth * 2);
                        scrollRef.current?.scrollTo({ x, animated: false });
                        setScrollX(x);
                      }
                    : undefined
                }
                onPress={() => {
                  if (!isSelected) onSelect(station);
                }}
              >
                <Text
                  className={`text-sm font-medium ${isSelected ? "text-accent-soft-foreground" : "text-default-foreground"}`}
                  numberOfLines={1}
                >
                  {station.name}
                </Text>
                <Text
                  className={`text-sm ${isSelected ? "text-accent-soft-foreground opacity-70" : "text-muted"}`}
                  style={styles.tabularNums}
                >
                  {formatDistance(station.distance)}
                </Text>
              </PressableFeedback>
            );
          })}
        </ScrollView>
        <EdgeFade side="left" isVisible={canScrollLeft} />
        <EdgeFade side="right" isVisible={canScrollRight} />
      </View>
    </View>
  );
}

interface StationSheetContentProps {
  station: Station;
  isOpen: boolean;
  stationsUrl: string | null;
  userLocation: UserLocation | null;
  /** The details below the live board, left out until the sheet has opened. */
  showDetails: boolean;
  onClose: () => void;
  onSelectStation: (station: Station) => void;
  onSelectLine: (line: Line) => void;
  /** The closest train stations, when the sheet was opened from the nearby button. */
  nearbyStations: NearbyStation[];
  onSelectNearbyStation: (station: Station) => void;
  onPeekHeightChange: (height: number) => void;
  onContentHeightChange: (height: number) => void;
}

function StationSheetContent({
  station,
  isOpen,
  stationsUrl,
  userLocation,
  showDetails,
  onClose,
  onSelectStation,
  onSelectLine,
  nearbyStations,
  onSelectNearbyStation,
  onPeekHeightChange,
  onContentHeightChange,
}: StationSheetContentProps) {
  const insets = useSafeAreaInsets();
  const bottomInset = useSheetBottomInset();
  const [type, setType] = useBoardType(nearbyStations.length > 0);
  const { animatedSheetHeight, animatedLayoutState } = useBottomSheetInternal();
  // As in the line sheet, constrain the list on first opening so its last rows (including
  // About) scroll into view instead of extending below the visible sheet.
  const fillStyle = useAnimatedStyle(() => {
    const sheetHeight = animatedSheetHeight.get();
    const { handleHeight: measuredHandle } = animatedLayoutState.get();
    return sheetHeight > 0 && measuredHandle > 0 ? { maxHeight: sheetHeight - measuredHandle } : {};
  });
  const isRail = station.type === "rail";
  const arrivalsSupported = getCountry(station.id) !== "lu";
  const board = useStationBoard(station.id, type, isOpen && isRail);

  // The sheet peeks down to the end of the first train, below the header. The train is measured
  // once the board has loaded, and then kept, so refreshes and tab switches don't move the sheet.
  // Other stations have no board, so they peek down to their lines, or the header without any.
  const [headerHeight, setHeaderHeight] = useState(0);
  const [firstItemBottom, setFirstItemBottom] = useState(0);
  const [linesBottom, setLinesBottom] = useState(0);
  const hasLines = getStationLines(station.id).length > 0;
  const isPeekFinal = useRef(false);
  const [scrollRef, scrollOffset] = useSheetScrollOffset<FlatList<BoardTrain>>();
  const hasBoard = board.data !== null || board.error !== null;

  useEffect(() => {
    if (!headerHeight || (isRail ? !firstItemBottom : hasLines && !linesBottom)) return;
    const contentHeight = isRail ? firstItemBottom : linesBottom;
    onPeekHeightChange(handleHeight + headerHeight + contentHeight + Math.max(insets.bottom, 12));
  }, [
    isRail,
    hasLines,
    headerHeight,
    firstItemBottom,
    linesBottom,
    insets.bottom,
    onPeekHeightChange,
  ]);
  const onLinesBottomChange = useCallback(
    (bottom: number) =>
      setLinesBottom((current) => (Math.abs(current - bottom) < 1 ? current : bottom)),
    [],
  );
  const { name, place } = splitStationName(station);

  // A stable callback, so the memoized board skips the sheet's other re-renders.
  const onFirstItemBottomChange = useCallback(
    (bottom: number) => {
      if (isPeekFinal.current) return;
      setFirstItemBottom((current) => (Math.abs(current - bottom) < 1 ? current : bottom));
      if (hasBoard) isPeekFinal.current = true;
    },
    [hasBoard],
  );

  // The actions scroll away with the board, as if they were its top, while the tabs stay pinned
  // once they reach the title: more trains fit, and scrolling back up brings the actions back.
  const [actionsHeight, setActionsHeight] = useState(0);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const collapsedBy = useDerivedValue(() =>
    Math.min(Math.max(scrollOffset.get(), 0), actionsHeight),
  );
  // Once they're mostly gone, presses go to the board beneath them instead.
  useAnimatedReaction(
    () => actionsHeight > 0 && collapsedBy.get() > actionsHeight / 2,
    (collapsed, previous) => {
      if (collapsed !== previous) scheduleOnRN(setIsCollapsed, collapsed);
    },
  );
  const actionsStyle = useAnimatedStyle(() => ({
    opacity: interpolate(collapsedBy.get(), [0, actionsHeight * 0.7], [1, 0], Extrapolation.CLAMP),
    transform: [{ translateY: -collapsedBy.get() }],
  }));
  const tabsStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -collapsedBy.get() }],
  }));

  const selectType = useCallback(
    (next: BoardType) => {
      if (next === type) return;
      haptics.selection();
      setType(next);
    },
    [type, setType],
  );

  return (
    <Animated.View style={[styles.fill, fillStyle]}>
      <PinnedSheetHeader onHeightChange={setHeaderHeight} collapsedBy={collapsedBy}>
        <View className="px-4" pointerEvents="box-none">
          <SheetHeader title={name} titleLines={2} closeLabel="Close station" onClose={onClose}>
            <StationSubtitle
              station={station}
              timestamp={board.data?.timestamp}
              hasError={board.error !== null}
              isOnline={board.isOnline}
              isOpen={isOpen}
              userLocation={userLocation}
              place={place}
            />
          </SheetHeader>
          {nearbyStations.length > 1 ? (
            <NearbySwitcher
              stations={nearbyStations}
              selectedId={station.id}
              onSelect={onSelectNearbyStation}
            />
          ) : null}
          {/* Clipped, so the actions slide away beneath the subtitle rather than over it. */}
          <View
            className="overflow-hidden"
            pointerEvents={isCollapsed ? "none" : "auto"}
            importantForAccessibility={isCollapsed ? "no-hide-descendants" : "auto"}
            accessibilityElementsHidden={isCollapsed}
            onLayout={(event) => setActionsHeight(event.nativeEvent.layout.height)}
          >
            <Animated.View style={actionsStyle}>
              <QuickActions station={station} />
            </Animated.View>
          </View>
          {isRail ? (
            <Animated.View className="pt-3" style={tabsStyle}>
              <BoardTabs type={type} arrivalsSupported={arrivalsSupported} onChange={selectType} />
            </Animated.View>
          ) : null}
        </View>
        <SheetHeaderFade scrollOffset={scrollOffset} collapsedBy={collapsedBy} />
      </PinnedSheetHeader>
      <LiveBoard
        board={board}
        type={type}
        warning={getStationWarning(station.id)}
        onFirstItemBottomChange={onFirstItemBottomChange}
        isRail={isRail}
        scrollRef={scrollRef}
        headerHeight={headerHeight}
        bottomInset={bottomInset}
        onContentHeightChange={onContentHeightChange}
      >
        {showDetails ? (
          <StationDetails
            station={station}
            isOpen={isOpen}
            stationsUrl={stationsUrl}
            onSelectStation={onSelectStation}
            onSelectLine={onSelectLine}
            // Only the stops without a board peek down to their lines.
            onLinesBottomChange={isRail ? undefined : onLinesBottomChange}
          />
        ) : null}
      </LiveBoard>
    </Animated.View>
  );
}

/** Shown in the sheet if the station fails to render, so the map stays usable. */
function StationError({
  station,
  onRetry,
  onClose,
}: {
  station: Station;
  onRetry: () => void;
  onClose: () => void;
}) {
  const bottomInset = useSheetBottomInset();

  return (
    <BottomSheetView className="gap-2 px-4" style={{ paddingBottom: bottomInset }}>
      <SheetHeader
        title={station.name}
        titleLines={2}
        closeLabel="Close station"
        onClose={onClose}
      />
      <StatusMessage
        icon={CircleAlert}
        title="Something went wrong"
        description="This station couldn't be shown."
        onRetry={onRetry}
      />
    </BottomSheetView>
  );
}

interface StationSheetProps {
  station: Station;
  isOpen: boolean;
  /** The station GeoJSON the map shows, where nearby stations are found. */
  stationsUrl: string | null;
  userLocation: UserLocation | null;
  /** The step it opens at: the peek for a station picked afresh, or the one it was left at. */
  openStep: StationSheetStep;
  onStepChange: (step: StationSheetStep) => void;
  onClose: (action: SheetCloseAction) => void;
  onSelectStation: (station: Station) => void;
  onSelectLine: (line: Line) => void;
  nearbyStations: NearbyStation[];
  onSelectNearbyStation: (station: Station) => void;
  /** Where the sheet is, for the map controls that sit above it. */
  position: SheetPosition;
}

export function StationSheet({
  station,
  isOpen,
  stationsUrl,
  userLocation,
  openStep,
  onStepChange,
  onClose,
  onSelectStation,
  onSelectLine,
  nearbyStations,
  onSelectNearbyStation,
  position,
}: StationSheetProps) {
  const backgroundComponent = useSnowCap();
  const topInset = useSheetTopInset();
  const { height: screenHeight } = useWindowDimensions();
  const sheetRef = useRef<BottomSheet>(null);
  const [index, setIndex] = useState(-1);
  const [peekHeight, setPeekHeight] = useState(defaultStationPeekHeight);
  // Another station's height doesn't count, so coming back to one keeps its steps from the start.
  const [content, setContent] = useState({ stationId: station.id, height: 0 });
  const contentHeight = content.stationId === station.id ? content.height : 0;
  // The sheet opens as tall as its content, up to the top of the screen. The step in between is
  // only there when the content goes well past it.
  const hasMiddleStep =
    contentHeight === 0 ||
    handleHeight + contentHeight > (screenHeight - topInset) * middleStep + minStepGap;
  const [surfaceColor, mutedColor] = useThemeColor(["surface", "muted"]);

  // The sheet mounts open, since calls made before it has measured itself are dropped.
  const [initialIndex] = useState(isOpen ? 0 : -1);
  const isMounted = useRef(false);
  // A taller step it's coming back to, once its content has a height to size the steps by.
  const [pendingStep, setPendingStep] = useState<StationSheetStep | null>(null);

  // Opens small on every station, including when picking another one from the open sheet, and
  // at the step it was left at when coming back to it.
  useEffect(() => {
    if (!isMounted.current) {
      isMounted.current = true;
      return;
    }
    setPendingStep(null);
    if (!isOpen) sheetRef.current?.close();
    else if (openStep === "peek") sheetRef.current?.snapToIndex(0);
    else setPendingStep(openStep);
  }, [isOpen, station.id, openStep]);

  useEffect(() => {
    if (!pendingStep || contentHeight === 0) return;
    setPendingStep(null);
    // The top step is the last one, after the middle step if there is one.
    if (pendingStep === "top") sheetRef.current?.expand();
    else sheetRef.current?.snapToIndex(1);
  }, [pendingStep, contentHeight]);

  // Android back shrinks the sheet back to its peek, then closes it.
  useEffect(() => {
    if (!isOpen) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (index > 0) sheetRef.current?.snapToIndex(0);
      else onClose("back");
      return true;
    });
    return () => subscription.remove();
  }, [isOpen, index, onClose]);

  return (
    <BottomSheet
      accessible={false}
      ref={sheetRef}
      index={initialIndex}
      snapPoints={hasMiddleStep ? [peekHeight, `${middleStep * 100}%`] : [peekHeight]}
      topInset={topInset}
      animatedIndex={position.animatedIndex}
      animatedPosition={position.animatedPosition}
      enableOverDrag={false}
      enablePanDownToClose
      backgroundComponent={backgroundComponent}
      backgroundStyle={[sheetBackgroundStyle, { backgroundColor: surfaceColor }]}
      handleIndicatorStyle={{ backgroundColor: mutedColor }}
      onChange={(next) => {
        setIndex(next);
        if (next > 0) onStepChange(hasMiddleStep && next === 1 ? "middle" : "top");
        else if (next === 0) onStepChange("peek");
        if (next === -1 && isOpen) onClose("dismiss");
      }}
    >
      <ErrorBoundary
        key={station.id}
        fallback={(reset) => (
          <StationError station={station} onRetry={reset} onClose={() => onClose("back")} />
        )}
      >
        <StationSheetContent
          station={station}
          isOpen={isOpen}
          stationsUrl={stationsUrl}
          userLocation={userLocation}
          // Stops peek down to their bundled lines. Measure them during opening instead of
          // waiting for onChange, which fires only after the opening animation finishes.
          // Keep details when returning to a taller step so its height stays available.
          showDetails={(isOpen && station.type !== "rail") || index >= 0 || openStep !== "peek"}
          onClose={() => onClose("back")}
          onSelectStation={onSelectStation}
          onSelectLine={onSelectLine}
          nearbyStations={nearbyStations}
          onSelectNearbyStation={onSelectNearbyStation}
          onPeekHeightChange={setPeekHeight}
          onContentHeightChange={(height) => setContent({ stationId: station.id, height })}
        />
      </ErrorBoundary>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  nearbyChips: { gap: 8, paddingRight: 16 },
  edgeFade: { position: "absolute", top: 0, bottom: 0, width: edgeFadeWidth },
  edgeFadeLeft: { left: 0 },
  edgeFadeRight: { right: 0 },
  fill: { flex: 1 },
  noticeIcon: { marginTop: 2 },
  chevronUp: { transform: [{ rotate: "180deg" }] },
  tabularNums: { fontVariant: ["tabular-nums"] },
});

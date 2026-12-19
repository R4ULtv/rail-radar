import { useThemeColor } from "heroui-native/hooks";
import MapIcon from "lucide-react-native/icons/map";
import Navigation from "lucide-react-native/icons/navigation";
import NavigationOff from "lucide-react-native/icons/navigation-off";
import Settings from "lucide-react-native/icons/settings";
import Snowflake from "lucide-react-native/icons/snowflake";
import { Children, Fragment, useCallback, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type PressableProps,
} from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, G, Line, Path } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";
import { useUniwind } from "uniwind";

import { haptics } from "@/lib/haptics";
import { setPreference, usePreference } from "@/lib/preferences";

// Round map buttons, modelled on Apple Maps.
const controlSize = 40;
const center = controlSize / 2;
// Headings closer to north than this count as north-up.
const northThreshold = 1;
const controlGap = 10;
// Controls above the sheets are gone halfway from a sheet's smallest size to its next one.
const sheetControlsHiddenAt = 0.5;
// Small enough to leave the buttons some room around their icons.
const iconSize = 18;
// Lucide's arrow is weighted to the top right: its shape centers on (13.67, 10.33) of 24.
// Shifting it back by that much centers it in the button.
const arrowOffset = ((13.67 - 12) / 24) * iconSize;
// A little larger than the other icons, so the location dot on it stays legible.
const nearbyIconSize = 22;

type Direction = "N" | "E" | "S" | "W";
const directions: Direction[] = ["N", "E", "S", "W"];

// Critically damped and quick: the dial catches up with the map without bouncing.
const dialSpring = { stiffness: 1500, damping: 2 * Math.sqrt(1500), mass: 1 };

function normalizeHeading(heading: number) {
  "worklet";
  return ((heading % 360) + 360) % 360;
}

function isNorthUp(heading: number) {
  "worklet";
  const normalized = normalizeHeading(heading);
  return Math.min(normalized, 360 - normalized) <= northThreshold;
}

/** The cardinal direction the map faces, like the letter in Apple Maps' compass. */
function facingDirection(heading: number): Direction {
  "worklet";
  return directions[Math.round(normalizeHeading(heading) / 90) % 4];
}

/**
 * Tracks the map heading for the compass. It's only a shared value, so the map screen doesn't
 * re-render as the map turns.
 */
export function useMapHeading() {
  const heading = useSharedValue(0);
  const lastHeading = useRef(0);
  // The camera reports its heading on every frame, also while only panning or zooming. Setting
  // the shared value always schedules work on the UI thread, so unchanged headings are skipped.
  const onHeadingChange = useCallback(
    (value: number) => {
      if (value === lastHeading.current) return;
      lastHeading.current = value;
      heading.set(value);
    },
    [heading],
  );

  return { heading, onHeadingChange };
}

/** The round, raised surface behind a control or a group of them. */
function MapControlSurface({ children }: { children: ReactNode }) {
  const [surface, border] = useThemeColor(["surface", "border"]);

  return (
    <View style={[styles.surface, { backgroundColor: surface, borderColor: border }]}>
      {children}
    </View>
  );
}

/** A control's button, without its surface. Pressing it dims the icon, as in Apple Maps. */
function MapControlButton(props: Omit<PressableProps, "style">) {
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={4}
      style={({ pressed }) => [styles.button, { opacity: pressed ? 0.5 : 1 }]}
      {...props}
    />
  );
}

function MapControl(props: Omit<PressableProps, "style">) {
  return (
    <MapControlSurface>
      <MapControlButton {...props} />
    </MapControlSurface>
  );
}

/** Controls stacked on one surface, like Apple Maps' map and location buttons. */
export function MapControlGroup({ children }: { children: ReactNode }) {
  const separator = useThemeColor("separator");

  return (
    <MapControlSurface>
      {Children.toArray(children).map((child, index) => (
        <Fragment key={index}>
          {index > 0 ? (
            <View style={[styles.groupSeparator, { backgroundColor: separator }]} />
          ) : null}
          {child}
        </Fragment>
      ))}
    </MapControlSurface>
  );
}

export function SettingsButton({ onPress }: { onPress: () => void }) {
  const foreground = useThemeColor("foreground");

  return (
    <MapControl accessibilityLabel="Settings" onPress={onPress}>
      <Settings size={iconSize} color={foreground} />
    </MapControl>
  );
}

export function SnowfallButton() {
  const enabled = usePreference("snowfall");
  const [surface, muted] = useThemeColor(["surface", "muted"]);
  const activeColor = useUniwind().theme === "dark" ? "#bae6fd" : "#0369a1";

  return (
    <MapControl
      accessibilityRole="switch"
      accessibilityLabel="Snow on the map"
      accessibilityState={{ checked: enabled }}
      onPress={() => {
        haptics.selection();
        setPreference("snowfall", !enabled);
      }}
    >
      <Snowflake size={iconSize} color={enabled ? activeColor : muted} />
      {!enabled ? (
        <Svg
          style={StyleSheet.absoluteFill}
          width={controlSize}
          height={controlSize}
          accessible={false}
        >
          <Path d="M12 12L28 28" stroke={surface} strokeWidth={4} strokeLinecap="round" />
          <Path d="M12 12L28 28" stroke={muted} strokeWidth={1.6} strokeLinecap="round" />
        </Svg>
      ) : null}
    </MapControl>
  );
}

/** A sheet's snap index and the top of the sheet, as Gorhom Bottom Sheet reports them. */
export interface SheetPosition {
  animatedIndex: SharedValue<number>;
  animatedPosition: SharedValue<number>;
}

/**
 * How a sheet was closed: its close button and Android's back button go back to whatever it was
 * opened from, while swiping it away closes that too.
 */
export type SheetCloseAction = "back" | "dismiss";

/** Starts closed: index -1, at the bottom of the screen. */
export function useSheetPosition(): SheetPosition {
  const { height } = useWindowDimensions();
  const animatedIndex = useSharedValue(-1);
  const animatedPosition = useSharedValue(height);
  return { animatedIndex, animatedPosition };
}

/** Where a fully open sheet stops, just below the status bar. */
export function useSheetTopInset() {
  return useSafeAreaInsets().top + 8;
}

/** The space below every sheet's content, clear of the home indicator. */
export function useSheetBottomInset() {
  return useSafeAreaInsets().bottom + 16;
}

/**
 * Whether one of the sheets is fully open. Sheets are only as tall as their content, so an open
 * sheet can still leave most of the map uncovered.
 */
export function useIsSheetFullyOpen(sheets: SheetPosition[]) {
  const topInset = useSheetTopInset();
  const [isFullyOpen, setIsFullyOpen] = useState(false);

  useAnimatedReaction(
    () => sheets.some((sheet) => sheet.animatedPosition.value <= topInset + 1),
    (fullyOpen, previous) => {
      if (fullyOpen !== previous) scheduleOnRN(setIsFullyOpen, fullyOpen);
    },
  );

  return isFullyOpen;
}

// Named worklets rather than inline callbacks: the React Compiler hoists callbacks that capture
// nothing out of the worklet that calls them, and a hoisted plain function can't run on the UI
// thread.
function highestTop(top: number, sheet: SheetPosition) {
  "worklet";
  return Math.min(top, sheet.animatedPosition.value);
}

function sheetHiddenProgress(sheet: SheetPosition) {
  "worklet";
  return sheet.animatedIndex.value / sheetControlsHiddenAt;
}

function overlayHiddenProgress(sheet: SheetPosition) {
  "worklet";
  return (sheet.animatedIndex.value + 1) / sheetControlsHiddenAt;
}

/**
 * Keeps its controls just above the sheets, like Apple Maps, following them as they're dragged.
 * They fade out as a sheet opens beyond its smallest size, or as an overlay opens at all.
 */
export function SheetControls({
  sheets,
  overlays = [],
  side = "right",
  children,
}: {
  sheets: SheetPosition[];
  /** Sheets with a single size, which hide the controls while they're open. */
  overlays?: SheetPosition[];
  /** The screen edge the controls sit against. */
  side?: "left" | "right";
  children: ReactNode;
}) {
  const { height } = useWindowDimensions();
  const controlsHeight = useSharedValue(0);
  const [isVisible, setIsVisible] = useState(true);
  const sheetTop = useDerivedValue(() => [...sheets, ...overlays].reduce(highestTop, height));
  // How far the controls are from hidden, from 0 (shown) to 1 (hidden). An overlay counts from
  // closed rather than from its smallest size, since that's its only one.
  const hiddenProgress = useDerivedValue(() =>
    Math.max(...sheets.map(sheetHiddenProgress), ...overlays.map(overlayHiddenProgress)),
  );

  useAnimatedReaction(
    () => hiddenProgress.value < 1,
    (visible, previous) => {
      if (visible !== previous) scheduleOnRN(setIsVisible, visible);
    },
  );

  const style = useAnimatedStyle(() => ({
    opacity: interpolate(hiddenProgress.value, [0, 1], [1, 0], Extrapolation.CLAMP),
    transform: [{ translateY: sheetTop.value - controlsHeight.value - controlGap }],
  }));

  return (
    <Animated.View
      pointerEvents={isVisible ? "box-none" : "none"}
      accessibilityElementsHidden={!isVisible}
      importantForAccessibility={isVisible ? "auto" : "no-hide-descendants"}
      style={[styles.sheetControls, side === "left" ? styles.left : styles.right, style]}
      onLayout={(event) => {
        controlsHeight.set(event.nativeEvent.layout.height);
      }}
    >
      {children}
    </Animated.View>
  );
}

/**
 * Keeps its controls at the top of the screen, fading them out as a sheet comes up to them. A sheet
 * that stops just short of the top would otherwise leave them sitting on its edge.
 */
export function TopControls({
  sheets,
  top,
  children,
}: {
  sheets: SheetPosition[];
  top: number;
  children: ReactNode;
}) {
  const { height } = useWindowDimensions();
  const controlsHeight = useSharedValue(0);
  const [isVisible, setIsVisible] = useState(true);
  const sheetTop = useDerivedValue(() => sheets.reduce(highestTop, height));
  const controlsBottom = useDerivedValue(() => top + controlsHeight.value);

  useAnimatedReaction(
    () => sheetTop.value > controlsBottom.value,
    (visible, previous) => {
      if (visible !== previous) scheduleOnRN(setIsVisible, visible);
    },
  );

  const style = useAnimatedStyle(() => ({
    opacity: interpolate(
      sheetTop.value,
      [controlsBottom.value, controlsBottom.value + controlGap * 2],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }));

  return (
    <Animated.View
      pointerEvents={isVisible ? "box-none" : "none"}
      accessibilityElementsHidden={!isVisible}
      importantForAccessibility={isVisible ? "auto" : "no-hide-descendants"}
      style={[styles.topControls, { top }, style]}
      onLayout={(event) => {
        controlsHeight.set(event.nativeEvent.layout.height);
      }}
    >
      {children}
    </Animated.View>
  );
}

/** Opens the map style sheet. */
export function MapStyleButton({ onPress }: { onPress: () => void }) {
  const foreground = useThemeColor("foreground");

  return (
    <MapControlButton
      accessibilityLabel="Map style"
      onPress={() => {
        haptics.tap();
        onPress();
      }}
    >
      <MapIcon size={iconSize} color={foreground} />
    </MapControlButton>
  );
}

// Lucide's train-front, drawn here so the badge below can cut into it.
const trainPaths = [
  "M8 3.1V7a4 4 0 0 0 8 0V3.1",
  "m9 15-1-1",
  "m15 15 1-1",
  "M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z",
  "m8 19-2 3",
  "m16 19 2 3",
];

/**
 * A train with the user's location dot on its corner, the same dot as on the map: trains near
 * you. The dot sits in a gap cut out of the train with the surface color.
 */
export function NearbyIcon({ size }: { size: number }) {
  const [foreground, accent, surface] = useThemeColor(["foreground", "accent", "surface"]);

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {/* Smaller and up to the left, leaving the corner to the dot. */}
      <G transform="translate(0.5 0.5) scale(0.86)">
        {trainPaths.map((d) => (
          <Path
            key={d}
            d={d}
            fill="none"
            stroke={foreground}
            strokeLinecap="round"
            strokeLinejoin="round"
            // Kept at the other icons' weight once scaled.
            strokeWidth={2 / 0.86}
          />
        ))}
      </G>
      <Circle cx={19.5} cy={19.5} r={4.75} fill={surface} />
      <Circle cx={19.5} cy={19.5} r={3.5} fill="#fff" />
      <Circle cx={19.5} cy={19.5} r={2.5} fill={accent} />
    </Svg>
  );
}

/**
 * Opens the live board of the closest train station. Labelled until it has been used once, since
 * the icon alone is new; after that it's a round control like the others.
 */
export function NearbyButton({
  isLoading,
  showLabel,
  onPress,
}: {
  isLoading: boolean;
  showLabel: boolean;
  onPress: () => void;
}) {
  const [foreground, accent] = useThemeColor(["foreground", "accent"]);

  return (
    <MapControlSurface>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Departures near me"
        accessibilityHint="Opens the live board of the closest train station"
        accessibilityState={{ busy: isLoading }}
        hitSlop={4}
        style={({ pressed }) => [
          showLabel ? styles.nearbyLabelled : styles.button,
          { opacity: pressed ? 0.5 : 1 },
        ]}
        onPress={() => {
          if (!isLoading) onPress();
        }}
      >
        {/* As wide either way, so the button keeps its size while it loads. */}
        <View style={styles.nearbyIcon}>
          {isLoading ? (
            <ActivityIndicator size="small" color={accent} />
          ) : (
            <NearbyIcon size={nearbyIconSize} />
          )}
        </View>
        {showLabel ? <Text style={[styles.nearbyLabel, { color: foreground }]}>Nearby</Text> : null}
      </Pressable>
    </MapControlSurface>
  );
}

export type LocationStatus = "idle" | "locating" | "located" | "off";

const locateLabels: Record<LocationStatus, string> = {
  idle: "Locate me",
  locating: "Finding your location",
  located: "Show my location",
  off: "Location is off",
};

/**
 * Apple Maps' location arrow: an outline once the user is found, filled while the map is
 * following them, and crossed out when location is unavailable. It goes in a
 * `MapControlGroup`, under the map style button.
 */
export function LocateButton({
  status,
  isCentered,
  onPress,
}: {
  status: LocationStatus;
  /** Whether Locate enabled following, until a map gesture or station selection stops it. */
  isCentered: boolean;
  onPress: () => void;
}) {
  const [foreground, accent, muted] = useThemeColor(["foreground", "accent", "muted"]);
  const Icon = status === "off" ? NavigationOff : Navigation;
  const color = status === "off" ? muted : status === "located" ? accent : foreground;
  const isFilled = status === "located" && isCentered;

  return (
    <MapControlButton
      accessibilityLabel={locateLabels[status]}
      accessibilityHint="Shows your location and the direction your phone is facing"
      accessibilityState={{ busy: status === "locating", selected: isFilled }}
      disabled={status === "locating"}
      onPress={onPress}
    >
      {/* Styled on a wrapper: Lucide passes an icon's style to each of its paths too, and
          react-native-svg throws on a path with an empty transform. */}
      <View
        style={{
          opacity: status === "locating" ? 0.5 : 1,
          // The same shape when off: changing it to undefined on a mounted view passes a null
          // transform, which development builds throw on.
          transform: [
            { translateX: status === "off" ? 0 : -arrowOffset },
            { translateY: status === "off" ? 0 : arrowOffset },
          ],
        }}
      >
        <Icon size={iconSize} color={color} fill={isFilled ? color : "none"} />
      </View>
    </MapControlButton>
  );
}

const ticks = Array.from({ length: 24 }, (_, index) => index * 15).filter((angle) => angle !== 0);

function CompassDial() {
  const [muted, danger] = useThemeColor(["muted", "danger"]);

  return (
    <Svg width={controlSize} height={controlSize} viewBox={`0 0 ${controlSize} ${controlSize}`}>
      {ticks.map((angle) => (
        <Line
          key={angle}
          x1={center}
          y1={3.5}
          x2={center}
          y2={angle % 90 === 0 ? 7.5 : 6}
          stroke={muted}
          strokeWidth={angle % 90 === 0 ? 1.4 : 1}
          strokeLinecap="round"
          transform={`rotate(${angle} ${center} ${center})`}
        />
      ))}
      <Path d={`M${center} 1.5 L${center + 3.5} 8 L${center - 3.5} 8 Z`} fill={danger} />
    </Svg>
  );
}

/**
 * Shown while the map is rotated; tap to turn north back up. The dial and its red
 * tip turn with the map, while the letter stays upright and names the facing direction.
 */
export function Compass({
  heading,
  onPress,
}: {
  heading: SharedValue<number>;
  onPress: () => void;
}) {
  const foreground = useThemeColor("foreground");
  // Only these re-render the compass, and only when they change.
  const [isRotated, setIsRotated] = useState(false);
  const [direction, setDirection] = useState<Direction>("N");
  useAnimatedReaction(
    () => !isNorthUp(heading.value),
    (rotated, previous) => {
      if (rotated !== previous) scheduleOnRN(setIsRotated, rotated);
    },
  );
  useAnimatedReaction(
    () => facingDirection(heading.value),
    (facing, previous) => {
      if (facing !== previous) scheduleOnRN(setDirection, facing);
    },
  );

  // The map's heading arrives from JS, unevenly on Android, so the dial springs towards it on
  // every frame instead of jumping from one heading to the next. It's unwrapped, so turning
  // past north goes from 359° to 361° rather than all the way back round.
  const dialHeading = useSharedValue(0);
  const dialTarget = useSharedValue(0);
  useAnimatedReaction(
    () => heading.value,
    (value) => {
      const turn = ((((value - dialTarget.get()) % 360) + 540) % 360) - 180;
      const target = dialTarget.get() + turn;
      dialTarget.set(target);
      dialHeading.set(withSpring(target, dialSpring));
    },
  );

  const containerStyle = useAnimatedStyle(() => ({
    opacity: withTiming(isRotated ? 1 : 0, { duration: 200 }),
  }));
  const dialStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${-dialHeading.value}deg` }],
  }));

  return (
    <Animated.View style={containerStyle} pointerEvents={isRotated ? "auto" : "none"}>
      <MapControl accessibilityLabel={`Facing ${direction}. Reset map to north`} onPress={onPress}>
        <Animated.View style={[StyleSheet.absoluteFill, dialStyle]}>
          <CompassDial />
        </Animated.View>
        <Text style={[styles.direction, { color: foreground }]}>{direction}</Text>
      </MapControl>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  surface: {
    borderRadius: controlSize / 2,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  button: {
    width: controlSize,
    height: controlSize,
    alignItems: "center",
    justifyContent: "center",
  },
  groupSeparator: { height: StyleSheet.hairlineWidth, marginHorizontal: 8 },
  direction: { fontSize: 13, fontWeight: "600" },
  sheetControls: { position: "absolute", top: 0, gap: controlGap },
  left: { left: 16, alignItems: "flex-start" },
  right: { right: 16 },
  nearbyLabelled: {
    height: controlSize,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 10,
    paddingRight: 16,
  },
  nearbyIcon: {
    width: nearbyIconSize,
    height: nearbyIconSize,
    alignItems: "center",
    justifyContent: "center",
  },
  nearbyLabel: { fontSize: 15, fontWeight: "600" },
  topControls: { position: "absolute", right: 16, gap: controlGap },
});

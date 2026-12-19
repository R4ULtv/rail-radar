import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useSharedValue,
  useAnimatedStyle,
  useFrameCallback,
  type SharedValue,
  withTiming,
  withDelay,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { useUniwind } from "uniwind";

import { useAppIsActive } from "@/hooks/use-app-is-active";
import { usePreference } from "@/lib/preferences";
import { useSeason } from "./season";

// A single UI-thread clock drives the same wind and fall speeds as the web map.
function Snowfall() {
  const { width, height } = useWindowDimensions();
  const dark = useUniwind().theme === "dark";
  const count = Math.min(80, Math.round((width * height) / 6800));
  const elapsed = useSharedValue(0);
  useFrameCallback(
    useCallback(
      ({ timeSincePreviousFrame }) => {
        "worklet";
        // Follow the display's cadence. After a stall, let snow lag instead of jumping ahead.
        if (timeSincePreviousFrame !== null) {
          elapsed.value += Math.min(timeSincePreviousFrame, 1000 / 30) / 1000;
        }
      },
      [elapsed],
    ),
  );

  return Array.from({ length: count }, (_, index) => (
    <Snowflake key={index} width={width} height={height} dark={dark} elapsed={elapsed} />
  ));
}

function Snowflake({
  width,
  height,
  dark,
  elapsed,
}: {
  width: number;
  height: number;
  dark: boolean;
  elapsed: SharedValue<number>;
}) {
  const [{ x, y, depth }] = useState(() => ({
    x: Math.random(),
    y: Math.random(),
    depth: Math.random(),
  }));
  const diameter = 1.1 + 2.3 * depth;
  const movement = useAnimatedStyle(() => {
    const t = elapsed.value;
    const wind = t * (4 + 7 * depth) + 10 * Math.sin(t * 0.65 + y * height);
    return {
      transform: [
        { translateX: ((x * (width + 40) + wind) % (width + 40)) - 20 },
        { translateY: ((y * (height + 16) + t * (12 + 30 * depth)) % (height + 16)) - 8 },
      ],
    };
  });

  return (
    <Animated.View
      style={[
        styles.flake,
        dark ? styles.darkFlake : styles.lightFlake,
        {
          width: diameter,
          height: diameter,
          opacity: 0.3 + depth * 0.52,
        },
        movement,
      ]}
    />
  );
}

const rays = Array.from({ length: 48 }, (_, index) => {
  const angle = (index * Math.PI) / 24;
  const radius = 52 + ((index * 17) % 46);
  const x = Math.cos(angle),
    y = Math.sin(angle);
  return `M${x * (radius - 12)} ${y * (radius - 12)}L${x * radius} ${y * radius}`;
}).join(" ");

function Burst({ x, y, color, delay }: { x: number; y: number; color: string; delay: number }) {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.set(withDelay(delay, withTiming(1, { duration: 1600, easing: Easing.linear })));
    return () => cancelAnimation(progress);
  }, [delay, progress]);
  const style = useAnimatedStyle(() => ({
    opacity: 1 - progress.value ** 2,
    transform: [{ translateY: 55 * progress.value ** 2 }, { scale: 1 - (1 - progress.value) ** 3 }],
  }));
  return (
    <Animated.View style={[styles.burst, { left: `${x}%`, top: `${y}%` }, style]}>
      <Svg width={190} height={190} viewBox="-100 -100 200 200">
        <Path d={rays} stroke={color} strokeWidth={2.5} strokeLinecap="round" />
      </Svg>
    </Animated.View>
  );
}

function Fireworks() {
  const dark = useUniwind().theme === "dark";
  return (
    <>
      <Burst x={66} y={28} color={dark ? "#ffcf76" : "#e17b19"} delay={350} />
      <Burst x={30} y={46} color={dark ? "#beb1ff" : "#7066e1"} delay={1000} />
      <Burst x={58} y={54} color={dark ? "#ff9898" : "#e34857"} delay={1700} />
      <Burst x={42} y={25} color={dark ? "#ffdf96" : "#e17b19"} delay={2100} />
    </>
  );
}

export function HolidayEffects({ visible }: { visible: boolean }) {
  const { phase, motion, snowSeason } = useSeason();
  const active = useAppIsActive();
  const snow = usePreference("snowfall");
  const [finished, setFinished] = useState(false);
  const running = active && visible && motion;
  const celebrate = running && phase === "new-year" && !finished;
  useEffect(() => {
    if (!celebrate) return;
    const timeout = setTimeout(() => setFinished(true), 3800);
    return () => clearTimeout(timeout);
  }, [celebrate]);

  if (!celebrate && !(running && snow && snowSeason)) return null;
  return (
    <View
      pointerEvents="none"
      style={styles.overlay}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {celebrate ? <Fireworks /> : <Snowfall />}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, overflow: "hidden" },
  flake: { position: "absolute", top: 0, left: 0, borderRadius: 2 },
  darkFlake: { backgroundColor: "#eef5ff" },
  lightFlake: { backgroundColor: "#fff", boxShadow: "0 0.5px 2px 0.5px rgba(62,95,137,0.55)" },
  burst: { position: "absolute", marginLeft: -95, marginTop: -95 },
});

import type { BottomSheetBackgroundProps } from "@gorhom/bottom-sheet";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { usePreference } from "@/lib/preferences";
import { useSeason } from "./season";

// Draw on the sheet itself so the snow follows every drag without covering the handle.
function SnowCap({ style, animatedPosition, animatedIndex }: BottomSheetBackgroundProps) {
  const edge = useAnimatedStyle(() => ({
    opacity: Math.min(
      1,
      Math.max(0, animatedPosition.value / 18),
      Math.max(0, 1 + animatedIndex.value),
    ),
  }));
  return (
    <View pointerEvents="none" style={style}>
      <Animated.View style={[styles.edge, edge]}>
        <Svg width="100%" height={15} viewBox="0 0 300 15" preserveAspectRatio="none">
          <Path
            fill="#b9ccf3"
            d="M0 11Q12 4 25 6L53 5L84 6L104 8L142 8Q135 11 124 10L78 11Q76 17 71 12Q68 10 54 11L31 11Q25 17 22 11Q17 9 0 11M199 10Q224 4 255 7Q288 3 300 11Q274 9 270 11Q266 16 263 11Z"
          />
          <Path
            fill="#f0f7ff"
            d="M0 11Q9 4 27 5Q43-3 66 4Q81 1 96 6Q116 4 142 8Q73 8 71 10Q32 6 0 11M199 10Q218 5 231 6Q247 0 259 5Q288 1 300 11Q285 6 261 9Q216 8 199 10"
          />
        </Svg>
      </Animated.View>
    </View>
  );
}

export function useSnowCap() {
  const { snowSeason } = useSeason();
  const enabled = usePreference("snowfall");
  return enabled && snowSeason ? SnowCap : undefined;
}

const styles = StyleSheet.create({
  edge: { position: "absolute", left: 16, right: 16, top: -10 },
});

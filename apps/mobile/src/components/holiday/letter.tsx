import { holidayNotes, type HolidayNoteId } from "@repo/data/holiday";
import { Button } from "heroui-native/button";
import { useThemeColor } from "heroui-native/hooks";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { G, Path, Rect } from "react-native-svg";

import { useSheetBottomInset } from "@/components/map-controls";
import { PageSheetHandle } from "@/components/page-sheet-handle";
import { haptics } from "@/lib/haptics";

function Postmark({ newYear }: { newYear: boolean }) {
  const [surface, muted] = useThemeColor(["surface", "muted"]);
  return (
    <Svg width={168} height={96} viewBox="0 0 168 96" accessible={false}>
      <G transform="translate(10 9) rotate(-6 32 36) scale(1.1)" fill="#fff9ef">
        <Rect
          width={64}
          height={72}
          fill="#fff9ef"
          stroke={surface}
          strokeWidth={4.6}
          strokeLinecap="round"
          strokeDasharray={[0.01, 7.99]}
          strokeDashoffset={4}
        />
        <Rect x="5" y="5" width="54" height="62" fill="#d62932" />
        <Path d="M13 15l1 3 3 1-3 1-1 3-1-3-3-1 3-1zm37 19 1.3 4 3.7 1-3.7 1-1.3 4-1-4-4-1 4-1zM46 10l.9 2.8 2.8.9-2.8.9L46 17.5l-.9-2.9-2.8-.9 2.8-.9z" />
        <G fill="none" stroke="#fff9ef" strokeWidth="2.6" strokeLinecap="round">
          <Path d="M22 12h.1M51 24h.1M12 32h.1M15 44h.1M53 53h.1M21 25h.1M10 55h.1M41 23h.1" />
        </G>
        {newYear ? (
          <G fill="none" stroke="#fff9ef" strokeLinecap="round" strokeWidth="2.3">
            {Array.from({ length: 12 }, (_, i) => (
              <Path
                key={i}
                d={i % 2 ? "M32 29v-7" : "M32 31v-9m0-4v-1"}
                transform={`rotate(${i * 30} 32 37)`}
              />
            ))}
            <Path d="M11 59h.1M49 58h.1M22 56h.1M55 15h.1M30 62h.1" />
          </G>
        ) : (
          <>
            <Path d="M32 9l1.5 4 4.5.2-3.5 2.7 1.2 4.1-3.7-2.4-3.7 2.4 1.2-4.1-3.5-2.7 4.5-.2z" />
            <Path d="M32 20q-3 8-11 13l6-1q-3 6-10 10l8-1q-4 7-13 12 9 0 18-3v10h4V50q9 3 18 3-9-5-13-12l8 1q-7-4-10-10l6 1q-8-5-11-13Z" />
            <Path d="M5 61q14-6 28-2t26-2v10H5Z" />
            <Path d="M5 64q10-2 22-1t32-3v7H5Z" fill="#d62932" />
          </>
        )}
      </G>
      {[36, 44, 52, 60].map((y) => (
        <Path
          key={y}
          d={`M72 ${y}q11-6 21 0t21 0 21 0 19 0`}
          fill="none"
          stroke={muted}
          opacity={0.55}
          strokeWidth={1.5}
          strokeLinecap="round"
        />
      ))}
    </Svg>
  );
}

export function HolidayLetter({ id, onClose }: { id: HolidayNoteId; onClose: () => void }) {
  const bottom = useSheetBottomInset();
  const foreground = useThemeColor("foreground");
  const note = holidayNotes[id];
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={styles.page}>
      <PageSheetHandle />
      <ScrollView contentContainerStyle={styles.letter}>
        <Postmark newYear={id === "new-year"} />
        <Text
          accessibilityRole="header"
          className="text-3xl font-bold tracking-tight text-foreground"
        >
          {note.title}
        </Text>
        {note.paragraphs.map((text) => (
          <Text key={text} className="text-base leading-6 text-foreground">
            {text}
          </Text>
        ))}
        <View accessible accessibilityLabel="Raul">
          <Svg
            width={106}
            height={40}
            viewBox="0 0 106 40"
            fill="none"
            stroke={foreground}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2.3}
          >
            <Path d="M7 32Q12 17 20 7M3 16C6 8 32-1 32 7C32 14 16 21 12 21C22 23 25 36 42 36M43 20C40 14 28 27 32 29C35 31 42 22 45 18C36 34 47 28 54 18C44 34 55 31 63 17C54 33 65 29 73 15C85-7 71 3 68 20C66 31 73 27 80 21" />
            <Path
              d="M93 26Q84 22 85 16C86 11 92 14 93 18C99 7 108 12 93 26Z"
              fill="#ed3a42"
              stroke="#ed3a42"
            />
          </Svg>
        </View>
      </ScrollView>
      <View className="px-6 pt-3" style={{ paddingBottom: bottom }}>
        <Button
          size="lg"
          onPress={() => {
            haptics.tap();
            onClose();
          }}
        >
          <Button.Label>Done</Button.Label>
        </Button>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  letter: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 30,
    paddingVertical: 20,
    gap: 16,
  },
});

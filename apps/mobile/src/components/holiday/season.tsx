import { holidayPhase, type HolidayPhase } from "@repo/data/holiday";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { useAppIsActive } from "@/hooks/use-app-is-active";

const Season = createContext<{
  phase: HolidayPhase;
  entryPhase: HolidayPhase;
  motion: boolean;
  snowSeason: boolean;
}>({ phase: "off", entryPhase: "off", motion: false, snowSeason: false });

export function useSeason() {
  return useContext(Season);
}

export function SeasonProvider({ children }: { children: ReactNode }) {
  const active = useAppIsActive();
  const [phase, setPhase] = useState(() => holidayPhase(new Date()));

  const [entryPhase, setEntryPhase] = useState(phase);
  const motion = useHolidayMotion();

  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      const now = new Date();
      setPhase(holidayPhase(now));
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      timer = setTimeout(refresh, midnight.getTime() - now.getTime() + 50);
    }
    // Decorations change at midnight. Queue letters only on launch or return to the app.
    setEntryPhase(holidayPhase(new Date()));
    refresh();
    return () => clearTimeout(timer);
  }, [active]);

  const snowSeason = phase === "christmas" || phase === "winter";
  return <Season value={{ phase, entryPhase, motion, snowSeason }}>{children}</Season>;
}

// Reanimated gives the launch value. Also follow changes while the app stays open.
function useHolidayMotion() {
  const initial = useReducedMotion();
  const [reduced, setReduced] = useState(initial);
  useEffect(() => {
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => subscription.remove();
  }, []);
  return !reduced;
}

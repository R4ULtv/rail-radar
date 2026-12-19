import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { holidayPhase, type HolidayPhase } from "@repo/data/holiday";

const Season = createContext<HolidayPhase>("off");

export function useSeason() {
  return useContext(Season);
}

export function SeasonProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<HolidayPhase>("off");
  useEffect(() => {
    // oxlint-disable-next-line turbo/no-undeclared-env-vars -- DEV is a Vite compile-time constant.
    if (import.meta.env.DEV) {
      const preview = new URLSearchParams(location.search).get("holiday");
      if (
        preview === "christmas" ||
        preview === "winter" ||
        preview === "new-year" ||
        preview === "off"
      ) {
        setPhase(preview);
        return;
      }
    }

    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      const now = new Date();
      setPhase(holidayPhase(now));
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      timer = window.setTimeout(refresh, midnight.getTime() - now.getTime());
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  // Swap the head's own icon link: a second <link rel="icon"> may lose the browser's tie-break.
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (phase === "off" || !link) return;
    const href = link.getAttribute("href");
    const type = link.getAttribute("type");
    link.setAttribute("type", "image/svg+xml");
    link.setAttribute("href", "/assets/holiday/icon.svg");
    return () => {
      if (href === null) link.removeAttribute("href");
      else link.setAttribute("href", href);
      if (type === null) link.removeAttribute("type");
      else link.setAttribute("type", type);
    };
  }, [phase]);

  return <Season value={phase}>{children}</Season>;
}

export function RailIcon({ size }: { size: number }) {
  const festive = useSeason() !== "off";
  const icon = size === 30 ? "/icon@64px.png" : "/icon.svg";
  return (
    <img src={festive ? "/assets/holiday/icon.svg" : icon} alt="" width={size} height={size} />
  );
}

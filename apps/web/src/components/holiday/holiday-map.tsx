import { useRef, useState, useSyncExternalStore } from "react";
import { MailIcon, SnowflakeIcon, PartyPopperIcon } from "lucide-react";
import { Button } from "@repo/ui/components/button";
import { AnnouncementBanner } from "@/components/announcement-banner";
import { useSelectedStation } from "@/hooks/use-selected-station";
import type { HolidayPhase } from "@repo/data/holiday";
import { MapEffect } from "./effects";
import { HolidayNote, NoteBanner } from "./note";

const motion = () => window.matchMedia("(prefers-reduced-motion: reduce)");
function subscribe(callback: () => void) {
  const query = motion();
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

function stored(key: string) {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function remember(key: string, value: boolean) {
  try {
    if (value) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch {
    // The preference still applies for this visit.
  }
}

const snowKey = "holiday-2026:snow-off";

export default function HolidayMap({
  phase,
  ready,
}: {
  phase: Exclude<HolidayPhase, "off">;
  ready: boolean;
}) {
  const { selectedStation } = useSelectedStation();
  const reduced = useSyncExternalStore(subscribe, () => motion().matches);
  const newYear = phase === "new-year";
  const noteKey = newYear ? "holiday-2026:note:new-year" : "holiday-2026:note:christmas";
  const [dismissed, setDismissed] = useState(() => stored(noteKey));
  const mailButton = useRef<HTMLButtonElement>(null);
  const [reading, setReading] = useState(false);
  const [snow, setSnow] = useState(() => !stored(snowKey));
  const [replay, setReplay] = useState(0);

  function dismiss() {
    remember(noteKey, true);
    setDismissed(true);
  }

  return (
    <>
      {ready &&
        !reduced &&
        (newYear ? <MapEffect key={replay} kind="fireworks" /> : snow && <MapEffect kind="snow" />)}
      {/* One banner at a time: the note first, then any announcement. */}
      {!selectedStation && !dismissed && phase !== "winter" ? (
        <NoteBanner newYear={newYear} onRead={() => setReading(true)} onDismiss={dismiss} />
      ) : (
        <AnnouncementBanner />
      )}
      <HolidayNote
        newYear={newYear}
        open={reading}
        finalFocus={mailButton}
        onClose={() => {
          setReading(false);
          dismiss();
        }}
      />
      <div className="pointer-events-auto z-30 flex gap-2 [flex-direction:inherit]">
        <Button
          ref={mailButton}
          variant="outline"
          size="icon-sm"
          className="size-9 bg-card md:size-8 dark:bg-card"
          aria-label="Read Raul’s holiday note"
          title="Read Raul’s holiday note"
          aria-haspopup="dialog"
          onClick={() => setReading(true)}
        >
          <MailIcon />
        </Button>
        {!reduced &&
          (newYear ? (
            <Button
              variant="outline"
              size="icon-sm"
              className="size-9 bg-card md:size-8 dark:bg-card"
              aria-label="Replay fireworks"
              title="Replay fireworks"
              onClick={() => setReplay(replay + 1)}
            >
              <PartyPopperIcon />
            </Button>
          ) : (
            <Button
              variant="outline"
              size="icon-sm"
              className="size-9 bg-card aria-pressed:text-sky-200 md:size-8 dark:bg-card"
              aria-label="Snowfall"
              title={snow ? "Turn off snowfall" : "Turn on snowfall"}
              aria-pressed={snow}
              onClick={() => {
                remember(snowKey, snow);
                setSnow(!snow);
              }}
            >
              <SnowflakeIcon />
            </Button>
          ))}
      </div>
    </>
  );
}

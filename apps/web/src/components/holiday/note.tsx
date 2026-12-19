import { useId, type RefObject } from "react";
import { ArrowRightIcon, XIcon } from "lucide-react";
import { Button } from "@repo/ui/components/button";
import { Dialog, DialogContent, DialogTitle } from "@repo/ui/components/dialog";

function Stamp({ newYear }: { newYear: boolean }) {
  const edge = useId();
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 72"
      className="h-full w-auto -rotate-6 drop-shadow-sm"
      fill="#fff9ef"
    >
      <mask id={edge}>
        <rect width="64" height="72" fill="white" />
        <rect
          width="64"
          height="72"
          fill="none"
          stroke="black"
          strokeWidth="4.6"
          strokeLinecap="round"
          strokeDasharray=".01 7.99"
          strokeDashoffset="4"
        />
      </mask>
      <rect width="64" height="72" mask={`url(#${edge})`} />
      <rect x="5" y="5" width="54" height="62" fill="#d62932" />
      <path d="M13 15l1 3 3 1-3 1-1 3-1-3-3-1 3-1zm37 19 1.3 4 3.7 1-3.7 1-1.3 4-1-4-4-1 4-1zM46 10l.9 2.8 2.8.9-2.8.9L46 17.5l-.9-2.9-2.8-.9 2.8-.9z" />
      <g fill="none" stroke="#fff9ef" strokeWidth="2.6" strokeLinecap="round">
        <path d="M22 12h.1M51 24h.1M12 32h.1M15 44h.1M53 53h.1M21 25h.1M10 55h.1M41 23h.1" />
      </g>
      {newYear ? (
        <g fill="none" stroke="#fff9ef" strokeLinecap="round" strokeWidth="2.3">
          {Array.from({ length: 12 }, (_, i) => (
            <path
              key={i}
              d={i % 2 ? "M32 29v-7" : "M32 31v-9m0-4v-1"}
              transform={`rotate(${i * 30} 32 37)`}
            />
          ))}
          <path d="M11 59h.1M49 58h.1M22 56h.1M55 15h.1M30 62h.1" />
        </g>
      ) : (
        <>
          <path d="M32 9l1.5 4 4.5.2-3.5 2.7 1.2 4.1-3.7-2.4-3.7 2.4 1.2-4.1-3.5-2.7 4.5-.2z" />
          <path d="M32 20q-3 8-11 13l6-1q-3 6-10 10l8-1q-4 7-13 12 9 0 18-3v10h4V50q9 3 18 3-9-5-13-12l8 1q-7-4-10-10l6 1q-8-5-11-13Z" />
          <path d="M5 61q14-6 28-2t26-2v10H5Z" />
          <path d="M5 64q10-2 22-1t32-3v7H5Z" fill="#d62932" />
        </>
      )}
    </svg>
  );
}

export function NoteBanner({
  newYear,
  onRead,
  onDismiss,
}: {
  newYear: boolean;
  onRead: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="pointer-events-auto absolute top-16 left-4 right-4 z-40 flex max-w-md items-center rounded-3xl bg-card pr-2 font-sans text-card-foreground shadow-md ring-1 ring-border md:top-4 md:left-[21.75rem] md:right-auto [@media(max-height:430px)]:hidden">
      <button
        type="button"
        onClick={onRead}
        aria-haspopup="dialog"
        className="group flex flex-1 items-center gap-3.5 rounded-3xl px-4 py-3 max-[345px]:gap-2.5 max-[345px]:px-2.5 text-left outline-offset-2 focus-visible:outline-2"
      >
        <span className="h-10 shrink-0 motion-safe:transition-transform motion-safe:group-hover:-rotate-6 md:h-11">
          <Stamp newYear={newYear} />
        </span>
        <span>
          <span className="block text-sm font-semibold tracking-tight">
            {newYear ? "Happy New Year!" : "Our first Christmas together"}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground group-hover:text-foreground">
            A note from Raul
            <ArrowRightIcon className="size-3.5 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
          </span>
        </span>
      </button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Dismiss holiday note"
        onClick={onDismiss}
        className="text-muted-foreground hover:text-foreground"
      >
        <XIcon className="size-3.5" />
      </Button>
    </div>
  );
}

export function HolidayNote({
  newYear,
  open,
  finalFocus,
  onClose,
}: {
  newYear: boolean;
  open: boolean;
  finalFocus: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogContent
        finalFocus={finalFocus}
        className="max-h-[90svh] gap-4 overflow-y-auto p-6 sm:p-8"
      >
        <div className="mb-1 flex h-16 items-center" aria-hidden="true">
          <Stamp newYear={newYear} />
          <svg
            width="86"
            height="34"
            className="-ml-2 text-muted-foreground/40"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
          >
            {[6, 13, 20, 27].map((y) => (
              <path key={y} d={`M2 ${y}q11-6 21 0t21 0 21 0 19 0`} />
            ))}
          </svg>
        </div>
        <DialogTitle className="text-2xl font-semibold tracking-tight text-balance">
          {newYear ? "Happy New Year!" : "Merry Christmas!"}
        </DialogTitle>
        <div className="space-y-4 text-[15px] leading-relaxed text-pretty text-foreground/80">
          {newYear ? (
            <>
              <p>
                One of my favourite things about Rail Radar’s first year is knowing that someone,
                somewhere, opened this map to find their train home.
              </p>
              <p>
                Thanks for being here from the start. Here’s to new places, old friends and a window
                seat in 2027.
              </p>
            </>
          ) : (
            <>
              <p>
                I started building Rail Radar in my spare time earlier this year. It makes me smile
                to think this little map might help someone catch their train home for Christmas.
              </p>
              <p>
                Whether you’re travelling today or just watching the snow fall on the map, thanks
                for being here for our first Christmas.
              </p>
              <p>Safe travels,</p>
            </>
          )}
        </div>
        <p>
          <span className="sr-only">Raul</span>
          <svg
            aria-hidden="true"
            viewBox="0 0 106 40"
            className="h-10 w-auto"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2.3"
          >
            <path d="M7 32Q12 17 20 7M3 16C6 8 32-1 32 7C32 14 16 21 12 21C22 23 25 36 42 36M43 20C40 14 28 27 32 29C35 31 42 22 45 18C36 34 47 28 54 18C44 34 55 31 63 17C54 33 65 29 73 15C85-7 71 3 68 20C66 31 73 27 80 21" />
            <path
              d="M93 26Q84 22 85 16C86 11 92 14 93 18C99 7 108 12 93 26Z"
              fill="#ed3a42"
              stroke="#ed3a42"
            />
          </svg>
        </p>
      </DialogContent>
    </Dialog>
  );
}

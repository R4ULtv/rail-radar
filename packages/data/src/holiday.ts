export type HolidayPhase = "off" | "christmas" | "winter" | "new-year";

// A one-off celebration. Use the visitor's calendar, including on New Year's Eve.
export function holidayPhase(date: Date): HolidayPhase {
  const day = date.getDate();
  if (date.getFullYear() === 2027 && date.getMonth() === 0 && day === 1) return "new-year";
  if (date.getFullYear() !== 2026 || date.getMonth() !== 11 || day < 18) return "off";
  if (day < 27) return "christmas";
  return day < 31 ? "winter" : "new-year";
}

export type HolidayNoteId = "christmas" | "new-year";

export const holidayNotes = {
  christmas: {
    title: "Merry Christmas!",
    paragraphs: [
      "I started building Rail Radar in my spare time earlier this year. It makes me smile to think this little map might help someone catch their train home for Christmas.",
      "Whether you’re travelling today or just watching the snow fall on the map, thanks for being here for our first Christmas.",
      "Safe travels,",
    ],
  },
  "new-year": {
    title: "Happy New Year!",
    paragraphs: [
      "One of my favourite things about Rail Radar’s first year is knowing that someone, somewhere, opened this map to find their train home.",
      "Thanks for being here from the start. Here’s to new places, old friends and a window seat in 2027.",
    ],
  },
} as const;

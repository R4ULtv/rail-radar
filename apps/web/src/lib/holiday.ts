export type HolidayPhase = "off" | "christmas" | "winter" | "new-year";

// A one-off celebration. Use the visitor's calendar, including on New Year's Eve.
export function holidayPhase(date: Date): HolidayPhase {
  const day = date.getDate();
  if (date.getFullYear() === 2027 && date.getMonth() === 0 && day === 1) return "new-year";
  if (date.getFullYear() !== 2026 || date.getMonth() !== 11 || day < 18) return "off";
  if (day < 27) return "christmas";
  return day < 31 ? "winter" : "new-year";
}

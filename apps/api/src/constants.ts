export const CACHE_TTL = {
  STATION_DATA: "public, max-age=25, stale-while-revalidate=5",
  SEARCH: "public, max-age=300, stale-while-revalidate=60",
  ANALYTICS: "public, max-age=300, stale-while-revalidate=60",
  RFI_STATUS: "public, max-age=300, stale-while-revalidate=60",
  STATIC_MAP: "public, max-age=2592000, s-maxage=2592000",
  GEOJSON: "public, max-age=86400, stale-while-revalidate=3600",
  OPERATORS: "public, max-age=86400, stale-while-revalidate=3600",
  LINES: "public, max-age=86400",
  OPENAPI: "public, max-age=3600",
} as const;

export const FETCH_TIMEOUT_MS = 12_000;

export const STATION_SEARCH_LIMIT = 20;
export const TRENDING_LIMIT = 5;

export const VALID_PERIODS = ["hour", "day", "week", "month"] as const;
export const INVALID_PERIOD_MESSAGE = `Invalid period. Must be one of: ${VALID_PERIODS.join(", ")}`;
export type Period = (typeof VALID_PERIODS)[number];

export const PERIOD_INTERVALS = {
  hour: { value: 1, unit: "HOUR" },
  day: { value: 1, unit: "DAY" },
  week: { value: 7, unit: "DAY" },
  month: { value: 1, unit: "MONTH" },
} as const;

export function getPeriodInterval(period: Period) {
  return PERIOD_INTERVALS[period];
}

// Station ID validation pattern for SQL injection prevention
// SECURITY: Only allows alphanumeric station IDs like "IT1728" or "CH123"
export const STATION_ID_PATTERN = /^[A-Z]{2,3}\d+$/;

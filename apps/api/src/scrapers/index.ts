import { COUNTRY_CODES, getCountry, type CountryCode } from "@repo/data/countries";

import type { ScrapeContext, ScrapeResult } from "./core";

import { scrapeBelgiumTrains } from "./belgium";
import { scrapeFinlandTrains } from "./finland";
import { scrapeTrains } from "./italy";
import { scrapeNetherlandsTrains } from "./netherlands";
import { scrapeNorwayTrains } from "./norway";
import { scrapeSwissTrains } from "./switzerland";
import { scrapeIrelandTrains } from "./ireland";
import { scrapeSwedenTrains } from "./sweden";
import { scrapeUKTrains } from "./uk";
import { scrapeGermanTrains } from "./germany";
import { scrapeDenmarkTrains } from "./denmark";
import { scrapePolandTrains } from "./poland";
import { scrapeFranceTrains } from "./france";
import { scrapeLuxembourgTrains } from "./luxembourg";
import { scrapeHungaryTrains } from "./hungary";
import { scrapeCzechTrains } from "./czech";

export * from "./core";

export type ScrapeFn = (
  stationId: string,
  type?: "arrivals" | "departures",
  env?: Record<string, unknown>,
  context?: ScrapeContext,
) => Promise<ScrapeResult>;

const scrapers: Partial<Record<CountryCode, ScrapeFn>> = {
  be: scrapeBelgiumTrains,
  ch: scrapeSwissTrains,
  fi: scrapeFinlandTrains,
  ie: scrapeIrelandTrains,
  it: scrapeTrains,
  nl: scrapeNetherlandsTrains,
  no: scrapeNorwayTrains,
  se: scrapeSwedenTrains,
  uk: scrapeUKTrains,
  de: scrapeGermanTrains,
  dk: scrapeDenmarkTrains,
  pl: scrapePolandTrains,
  fr: scrapeFranceTrains,
  lu: scrapeLuxembourgTrains,
  hu: scrapeHungaryTrains,
  cz: scrapeCzechTrains,
};

// Hidden countries (see HIDDEN_COUNTRIES) keep their scraper here but are not served.
export const SCRAPER_COUNTRIES = Object.freeze(
  (Object.keys(scrapers) as CountryCode[]).filter((country) => COUNTRY_CODES.includes(country)),
);

export function getScraperForStation(stationId: string): ScrapeFn | null {
  const country = getCountry(stationId);
  return country && SCRAPER_COUNTRIES.includes(country) ? (scrapers[country] ?? null) : null;
}

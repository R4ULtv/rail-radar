# Rail Radar API

Cloudflare Workers API that provides real-time European train data from official sources and analytics endpoints.

## Tech Stack

- [Hono](https://hono.dev/) - Lightweight web framework
- [Cloudflare Workers](https://workers.cloudflare.com/) - Serverless deployment

## OpenAPI

Fetch `GET /openapi.json` on the API host for the OpenAPI 3.1 specification. It includes
query filters, path parameters, response schemas and error codes for every endpoint.

## Endpoints

| Method | Path                          | Description                                                                                                                                                 |
| ------ | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/`                           | API info and endpoint documentation                                                                                                                         |
| `GET`  | `/openapi.json`               | Download the generated OpenAPI 3.1 specification                                                                                                            |
| `GET`  | `/robots.txt`                 | Blocks crawlers from indexing the API                                                                                                                       |
| `GET`  | `/operators`                  | List train operators with optional filtering                                                                                                                |
| `GET`  | `/operators/:slug`            | Get a single train operator by slug                                                                                                                         |
| `GET`  | `/lines`                      | Metro and light rail lines with ordered routes, without track (see below)                                                                                   |
| `GET`  | `/lines.geojson`              | The same lines as GeoJSON with full track (see below)                                                                                                       |
| `GET`  | `/map/static`                 | Static map image via Mapbox                                                                                                                                 |
| `GET`  | `/stations/nearest`           | Find the closest rail station with a live board within 50 km (requires `lat` and `lng`)                                                                     |
| `GET`  | `/stations/search`            | Station search endpoint returning JSON arrays                                                                                                               |
| `GET`  | `/stations.geojson`           | GeoJSON FeatureCollection of all stations (see below)                                                                                                       |
| `GET`  | `/stations/trending`          | Get trending stations ranked by unique visitors (`?period=hour\|day\|week\|month`, default: `day`)                                                          |
| `GET`  | `/stations/trending/:country` | Get country-filtered trending stations ranked by unique visitors (`it\|ch\|de\|fi\|be\|dk\|nl\|no\|se\|pl\|uk\|ie\|fr\|lu\|hu\|cz`, same `?period` options) |
| `GET`  | `/stations/:id`               | Get station with trains (`?type=arrivals\|departures`)                                                                                                      |
| `GET`  | `/stations/:id/lines`         | Lines serving a station, without track                                                                                                                      |
| `GET`  | `/stations/:id/lines.geojson` | Lines serving a station as GeoJSON with full track                                                                                                          |
| `GET`  | `/stations/:id/stats`         | Get station visit stats (`?period=hour\|day\|week\|month`, default: `day`)                                                                                  |
| `GET`  | `/analytics/overview`         | Get global analytics (total visits, unique visitors, country breakdown)                                                                                     |
| `GET`  | `/status/summary`             | Current health of each upstream data provider (see the [status app](../status/README.md))                                                                   |
| `GET`  | `/status/latency`             | 30 days of daily provider health and response-time percentiles                                                                                              |

### `GET /operators`

Returns a JSON object with `count` and `operators`.

- `?q=trenitalia`: text search across operator metadata
- `?country=it|international`: filter by served countries
- `?origin=it|international`: filter by operator origin country
- `?type=passenger|freight|metro|light-rail`: filter by operator type
- `?serviceType=high-speed|intercity|regional|commuter|night-train|international|scenic|intermodal|wagonload|block-train`: filter by service type
- Comma-separated values are supported for filters like `?country=it,ch`

### `GET /operators/:slug`

Returns a single operator object for the requested slug, or `404` if it does not exist.

### `GET /stations/search`

Returns an `application/json` array of `Station` objects:

- `?q=roma`: plain-text prefix search by station name or alias (max 20 results)
- `?q=DE11160`: exact station ID lookup
- Empty or missing `q` returns an empty array
- One-character non-ID queries return an empty array
- Inline coordinate, country, and type parsing is not supported

### French station boards

Rail Radar keeps its UIC-based station IDs. The API maps them to the stop-area IDs published by
Navitia's `sncf` coverage. Most matches come from NeTEx passenger stop assignments or UIC codes on
Navitia stop points. The remaining matches were checked by station name and location.

Boards use passenger-facing service brands in place of SNCF's internal network names. Long-distance
lines carry internal NeTEx codes such as `001B`, so those trains show `TGV` or `IC` from their brand
instead.

Since the NeTEx/SIRI switch on 24 November 2026, Navitia applies live updates to only part of the
board and returns the rest as `base_schedule`. The scraper therefore also reads SNCF's national
[SIRI-Lite estimated timetable](https://transport.data.gouv.fr/datasets/horaires-sncf) (about 13 MB of
XML). It streams the feed, keeps only the calls at the requested UIC stop, and caches them per station
for 60 seconds. A call matches a Navitia passage by train number and aimed Paris time. SIRI supplies
the expected time, platform, and cancellation. A train with no live data from either source shows no
delay and no status. If the SIRI feed fails or is over five minutes old, the board uses Navitia alone.
[Navitia documentation](https://doc.navitia.io/#realtime).

To refresh the mapping, download the [SNCF NeTEx timetable](https://transport.data.gouv.fr/resources/83195)
and run `python3 scripts/update-sncf-stop-areas.py <archive.zip>` from this workspace with
`SNCF_API_KEY` in the environment. Review the reported stations against the current catalogue.

### `GET /stations/trending`

Returns a JSON object with `timestamp`, `period`, and `stations`.

- Stations are ranked by `uniqueVisitors`, with `visits` used as a tie-breaker
- Each station still includes both `uniqueVisitors` and `visits`, so clients can show values like `20 (219)`
- `?period=hour|day|week|month` controls the analytics window
- `/stations/trending/:country` applies the same ranking within a single country

### `GET /stations.geojson`

Returns `application/geo+json` FeatureCollection consumed directly by Mapbox GL JS:

- No params: all stations (pre-serialized for performance)
- `?type=rail|metro|light|freight`: filter by station type
- `?country=it|ch|de|fi|be|dk|nl|no|se|pl|uk|ie|fr|lu|hu|cz`: filter by country
- Filters can be combined: `?type=rail&country=it`

### Lines

`/lines` and `/stations/:id/lines` return `{ count, lines }`. Each line is the canonical
`Line` from `@repo/data` (`id`, `code`, `name`, optional `description`, `type`, `color`,
`operator`, and ordered `routes`), with no geometry. A route is one branch's ordered station IDs
and an optional public `code`; the reverse direction shares the route, and a loop may repeat a
station, so stop sequences are returned as stored. `color` and `operator` may be `null`.

`/lines.geojson` and `/stations/:id/lines.geojson` return an `application/geo+json`
FeatureCollection selecting the same lines in the same order. Each Feature has `id` set to the line
ID, the same line object in `properties`, and the line's whole `MultiLineString` in `geometry`:
every branch and its full track, never clipped to the station. A line with no mapped track has
`geometry: null`. A track file that is missing or invalid is a deployment fault and returns a
generic `500`, so a line is never silently dropped or reported as unmapped.

Filters apply to all four endpoints, within the initial collection (every line, or the lines
serving the station). Filters intersect, comma-separated values within one filter match any of
them, and empty values mean no filter:

- `?id=it-milano-m1,it-milano-m2`: line IDs
- `?q=m3`: case- and diacritic-insensitive text match on line ID, code, name and route codes
- `?country=it|ch|de|fi|be|dk|nl|no|se|pl|uk|ie|fr|lu|hu|cz`: country, taken from the line ID prefix
- `?type=metro|light`: line type
- `?operator=atm-milano`: operator slug, as listed by `/operators`

Invalid `id`, `country`, `type` or `operator` values return `400`. Results keep catalog order.

`?include=stops` adds the stops of the selected lines, so a client can draw them without the
station registry; the station routes always include them. `stops` maps each station ID on any of
their routes to its `name`, `type`, `importance`, `geo` and `lines` (every line serving it,
selected or not), and `connections` lists the `id`, `code`, `name`, `type` and `color` of the lines
in `stops` that aren't in the selection. In the GeoJSON response both are top-level foreign members
of the FeatureCollection.

A client that already has the line catalog (from `/lines` or `@repo/data`) knows which lines serve
a station, so it can fetch only the lines it hasn't seen with `/lines.geojson?id=…&include=stops`
and keep each one for the session: line data only changes on deploy. The web app does this, so
stepping along a line it already has costs no request.

`/stations/:id/lines*` accepts any station in the registry, including rail hubs served by metro or
light lines. A known station with no linked lines returns an empty collection (`200`); an unknown
station returns `404` (checked before the filters). These routes read only local data and never
call a live-board provider.

Track files are served to the Worker from `packages/data/src/lines` through the `ASSETS` binding
(`run_worker_first`, so raw `/<line-id>.json` paths are not public and return the usual `404`).
Metadata requests never read them.

The data is a reviewed snapshot that ships with each deployment, not a live feed; it changes only
when the repository's line data is updated and the API is redeployed. Line track is derived from
OpenStreetMap, © OpenStreetMap contributors, available under the
[Open Database License](https://opendatacommons.org/licenses/odbl/). Consumers who reuse or
redistribute the geometry must credit OpenStreetMap and comply with ODbL terms, including
share-alike for derived databases.

### Caching

| Endpoint               | Cache                                   |
| ---------------------- | --------------------------------------- |
| `/operators`           | 24h cache, 1h stale-while-revalidate    |
| `/operators/:slug`     | 24h cache, 1h stale-while-revalidate    |
| `/lines*`              | 24h cache                               |
| `/stations/:id/lines*` | 24h cache                               |
| `/map/static`          | 30-day cache                            |
| `/stations/search`     | 5min cache, 1min stale-while-revalidate |
| `/stations.geojson`    | 24h cache, 1h stale-while-revalidate    |
| `/stations/:id`        | 25s cache, 5s stale-while-revalidate    |
| `/stations/:id/stats`  | 150s cache                              |
| `/stations/trending`   | 5min cache, 1min stale-while-revalidate |
| `/analytics/overview`  | 5min cache, 1min stale-while-revalidate |
| `/status/summary`      | 60s cache                               |
| `/status/latency`      | 15min cache                             |

Static map generation has a separate allowance of five Mapbox requests per minute per client IP.
All map parameters share that allowance. Static maps request WebP directly from Mapbox without
image conversion or fallback attempts. Cache hits use only the general
API rate limit, and invalid parameters do not consume the generation allowance. Exhausting the
allowance returns `429` with `Retry-After: 60` and `Cache-Control: no-store`. This Cloudflare rate limit
is approximate and local to each data center; it does not enforce a monthly Mapbox spending cap.

Static maps use a 30-day browser and Worker cache lifetime. Cache keys normalize numeric values
and default dimensions/zoom, ignore unused parameters, and use a fixed parameter order. Equivalent
requests therefore reuse one image instead of consuming additional Mapbox requests. HEAD requests
never generate an image. Worker caches are local to each data center and may evict images before
their lifetime ends.

Station statistics reuse the completed global top-station aggregate for 150 seconds within a
Cloudflare data center. This shortens the full station-statistics response cache from five minutes
to 150 seconds, keeping composed aggregate freshness within the previous five-minute budget. The
trade-off is that station-specific statistics may be queried more often; the aggregate cache saves
queries when traffic covers multiple stations, so representative multi-station traffic should be
measured when changing either lifetime.

Luxembourg departures use the standard 25-second station-response cache. Mobiliteit.lu enforces
the account quota of 500 requests/hour and 5,000 requests/day; no application-side quota counter is
maintained.

### Luxembourg live boards

The Mobiliteit.lu HAFAS API supplies live departures for CFL rail stations. Luxtram stops remain
available as static map data but do not expose live boards, matching the rail-only behavior used for
other countries. The provider's public interface does not provide an arrival-board operation, so
Luxembourg requests with `?type=arrivals` return `501` rather than presenting departures as arrivals.

### Rate Limiting

The static-map, station search, live-board, station statistics, trending-station, and analytics
overview endpoints share a burst limit per IP (15 requests per 10 seconds). Live boards also have a
sustained limit of 20 requests per minute per IP, shared across all station IDs, arrivals,
departures, and all other query strings. Switching stations does not reset this budget. Station
search, statistics, and trending use the burst limit without consuming the live-board minute
budget. Both live-board checks run before the station cache and upstream provider calls.

Rejected requests return HTTP `429`, `Cache-Control: no-store`, and a CORS-exposed `Retry-After`
header (10 seconds for the burst limit, 60 seconds for the station limit). The web app skips
automatic retries on `429` and waits at least the indicated cooldown before polling again.

Cloudflare's Workers rate-limit bindings are approximate and scoped to each Cloudflare location;
they are not a global quota. A `429` is a normal Worker response, so it can appear as a successful
execution in Workers metrics. Use HTTP response status in logs to distinguish allowed and rejected
requests. To reject abusive traffic before it invokes the Worker, configure a Cloudflare WAF
rate-limiting rule on the API hostname.

## Project Structure

```
src/
├── index.ts       # Main Hono app and route mounting
├── routes/
│   ├── analytics.ts        # Global analytics endpoint
│   ├── map.ts              # Static Mapbox image endpoint
│   ├── lines.ts            # Line collections and station membership (JSON and GeoJSON)
│   ├── operators.ts        # Operator list and detail endpoints
│   ├── root.ts             # API index and robots.txt
│   ├── stations.ts         # Search, live trains, stats, trending
│   ├── status.ts           # Provider health summary and 30-day history
│   └── stations-geojson.ts # Stations GeoJSON endpoint
├── scrapers/
│   ├── index.ts       # Scraper router (selects by country prefix)
│   ├── fetch.ts       # Shared fetch helper (timeout, error handling)
│   ├── italy.ts       # RFI data scraper (HTML parsing)
│   ├── switzerland.ts # Swiss transport API scraper
│   ├── germany.ts     # German Deutsche Bahn API scraper
│   ├── finland.ts     # Finnish Digitraffic API scraper
│   ├── belgium.ts     # Belgian iRail API scraper
│   ├── netherlands.ts # Dutch NS API scraper
│   ├── norway.ts      # Norwegian Entur API scraper
│   ├── sweden.ts      # Swedish Trafiklab API scraper
│   ├── poland.ts      # Polish PLK API scraper
│   ├── denmark.ts     # Danish Rejseplanen API scraper
│   ├── uk.ts          # UK National Rail API scraper
│   ├── ireland.ts     # Irish Rail API scraper
│   ├── france.ts      # French SNCF (Navitia) API scraper
│   ├── luxembourg.ts  # Mobiliteit.lu departures (CFL rail)
│   ├── hungary.ts     # MÁV ticketing timetable (jegy.mav.hu) arrivals and departures
│   └── czech.ts       # Czech Správa železnic scraper (HTML parsing)
├── analytics.ts   # Cloudflare Analytics Engine integration for visits and provider metrics
├── provider-probes.ts # Hourly provider checks (Czech boards use live requests only)
├── provider-status.ts # Provider health and latency queries
├── search.ts      # Deterministic station search
└── constants.ts   # Shared constants (cache TTL, timeouts, validation)
```

## Development

```bash
# Install dependencies
pnpm install

# Start development server
pnpm --filter=api dev
```

## Deployment

```bash
# Deploy to Cloudflare Workers
pnpm --filter=api deploy
```

Authenticate with `pnpm --filter=api exec cf auth login` before deploying, or set
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in CI. Requires a Cloudflare account with Workers enabled. Configuration is in `cloudflare.config.ts`; `wrangler.config.ts` holds bundler settings.

Provider-backed scrapers require these Worker secrets:

- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`
- `IP_HASH_PEPPER`
- `MAPBOX_TOKEN`
- `DB_CLIENT_ID`
- `DB_API_KEY`
- `NS_API_KEY`
- `LDBWS_API_KEY`
- `TRAFIKLAB_KEY`
- `PLK_API_KEY`
- `REJSEPLANEN_API_KEY`
- `SNCF_API_KEY`
- `MOBILITEIT_API_KEY`

The German provider requires an
[OpenBoards subscription](https://developers.deutschebahn.com/db-api-marketplace/apis/product/open-boards)
on the DB Marketplace application used for `DB_CLIENT_ID` and `DB_API_KEY`.

The Luxembourg key is issued free under CC BY 4.0 after registration with the Administration des
transports publics. For production, export it as `MOBILITEIT_API_KEY` in your shell, then save it as a Worker secret
(never in `cloudflare.config.ts`):

```bash
pnpm --filter=api exec cf workers secrets update MOBILITEIT_API_KEY \
  --worker rail-radar-api --type secret_text --text "$MOBILITEIT_API_KEY"
```

For local development, use `MOBILITEIT_API_KEY=...` in `apps/api/.env`, which is ignored by Git.

### Visitor IP hash pepper

Generate `IP_HASH_PEPPER` as a high-entropy random secret. The Worker uses it to generate visitor HMACs automatically; do not generate hashes manually.

```bash
openssl rand -base64 32
```

Export the generated value as `IP_HASH_PEPPER`, then update the deployed API:

```bash
pnpm --filter=api exec cf workers secrets update IP_HASH_PEPPER \
  --worker rail-radar-api --type secret_text --text "$IP_HASH_PEPPER"
```

For local development, put the generated value in `apps/api/.env` as `IP_HASH_PEPPER=...` and do not commit it. If the pepper is absent, the Worker warns and falls back to legacy unkeyed SHA-256. Setting or rotating the pepper resets unique-visitor continuity.

## Type Generation

To generate/synchronize types based on your Worker configuration:

```bash
pnpm --filter=api cf-typegen
```

Generated declarations are written to `.cloudflare/types/index.d.ts`. The API retains Wrangler
as the bundler used by `cf`; development, builds, deployments, versions, and type generation use `cf`.
Export secret values in your shell before running the update commands.

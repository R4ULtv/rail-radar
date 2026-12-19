# Changelog

All notable changes to the Rail Radar mobile app. Versions match `version` in `app.json`, and the
build number in parentheses matches `android.versionCode`. When known, release entries also note
the commit they were built from.

## [Unreleased]

## [0.7.4] (17) – 2026-12-19

### Added

- Christmas and New Year notes from Raul open once each and can be read again in Settings.
- Toggle snow directly on the map or in Map style. New Year brings a short fireworks display.

### Fixed

- Map style now scrolls so the controls and map credits stay accessible with large text.

## [0.7.3] (16) – 2026-12-08

### Added

- Station sheets list Connections: the other stations in the same hub, such as the metro or
  light rail stop under a main station, with the walking distance. Nearby stations no longer
  repeat them.
- Hannover Stadtbahn lines 1–9, 11 and 13, with their stops, tracks and the ÜSTRA logo.

### Changed

- Updated bundled station data, including the hubs that group connected stations.
- Updated Expo libraries to their latest SDK 55 patch releases.

### Fixed

- The station sheet's pinned header and tabs no longer jump back by a few pixels while the
  board scrolls and refreshes.

## [0.7.2] (15) – 2026-11-28

### Added

- Czech stations are available on the map and in offline search, with live arrivals and departures
  where Správa železnic provides them. Explore Prague metro lines A, B and C and Liberec tram 11
  with their stops, tracks and operator logos.

## [0.7.1] (14) – 2026-11-12

### Added

- When live trains can't be loaded, station sheets link to the service status page, which shows
  whether a country's train data provider is down. Settings lists it under Support too.

### Changed

- In line sheets, the stop the line is shown from has a chevron; tap it again to open that
  station. Tapping other stops still explores the line from them, and Close now returns to the
  station the line was opened from rather than the last stop tapped.
- Line subtitles show a small operator logo beside the operator name when artwork is available.
- Line sheet titles have no large badge, and Save and Share match the Close button's size.
- Station About sections show coordinates and the station ID directly. Hold either row to copy
  it, with coordinates formatted as latitude and longitude for use in maps.
- Line sheets do less rendering work: each stop draws its track as one piece, and long routes
  mount only the stops near the screen instead of most of the line at once.
- Animations and list scrolling apply on the UI thread directly, for slightly smoother
  scrolling on Android and lower CPU use in lists.
- Line sheets release their stops and diagram once they finish closing, so a closed line no
  longer keeps its views in memory.

### Fixed

- On Android, the map no longer stays grey after starting offline without location access; it
  opens at the last known position once the connection is back.
- Station sheets keep their lists within the visible sheet so the About rows remain reachable
  when a station has many lines.
- Metro and light rail station sheets show their bundled lines during opening, removing the
  pause before the line list appears.

## [0.7.0] (13) – 2026-11-09

### Added

- Interactive line diagrams with branches, your current stop and direction of travel. Choose a
  destination to see the next stop and stops remaining, or tap the diagram to explore a branch.
- Typical service hours and frequency for supported lines, with a status showing whether the
  line is scheduled to run now or when it opens next. These are timetables, not live departures.
- An optional metro and light rail map layer. Turn it on in the map style sheet to see the whole
  network when zoomed in.
- Freight yards, terminals and ports on the map and in search, with distinct icons.

### Changed

- Line sheets list stops in travel order. Tap a stop to view the line from there, with nearby
  stops expanded and the rest available on tap. Diagrams stay consistent when switching routes
  and remain readable in light and dark themes.
- Search highlights matching text, handles accents and gives nearby name matches priority over
  distant exact matches. Saved stations and lines come before recent stations.
- Station sheets show line badges for nearby stops, clearer city names and sharing for all
  stops. Coordinates and station IDs are tucked into an expandable About row.
- Station boards make more room for trains as you scroll, keeping tabs pinned. Notices and
  expandable train details are clearer, and boards without platform data hide that column.
- Updated bundled stations and operator branding, including Hungarian rail data. Unknown
  operators still show their names when no bundled logo is available.

### Fixed

- Bundled stations load correctly on iOS without requiring write access to app assets.
- Screen readers can reach controls and content inside bottom sheets.
- Line sheets no longer cut off their last rows on first opening, and hidden stops expand
  reliably while keeping the selected stop in view.
- Turning off location access while the map is open no longer crashes the locate button in
  development builds.

## [0.6.0] (12) – 2026-10-22

### Added

- Metro, light rail and tram lines: 192 lines across 14 countries are bundled with the app. Opening
  a line draws its track on the map and shows a sheet with its stops in order, its operator and,
  when available, a short description. Lines with several branches have a branch picker, and the
  open branch's stops are marked on the track.
- Each stop in a line shows the other lines that stop there and whether it is a train station.
  Tapping a stop opens its station, and going back returns to the line.
- Station sheets list the lines serving the station, with where each one runs, and draw their
  tracks on the map. Tapping one opens the line.
- A line opened from a station shows the two stops before and after it, with the station marked
  by a larger dot. The other stops stay collapsed behind rows that show them on tap. A line opened
  from search or a link shows all its stops.
- Save lines from the line sheet. Saved lines appear in the search sheet under Saved lines, and
  Settings can clear them.
- Search finds lines as well as stations, with saved lines first and each line's distance to its
  closest stop.
- Share a line. On Android, railradar24.com line links open the line in the app.

### Changed

- Metro and light rail stops can be saved again, so their lines are easy to reach.
- Closing a line opened from a station, with the close button or Android back, returns to the
  station at the step it was left at. Swiping the sheet down closes both.
- Android back shrinks the line sheet to its middle step before going back.
- The search field and empty states mention lines, and the saved count includes saved lines.
- Line tracks appear once the camera has finished moving to a station or line, keeping the move
  as smooth as in 0.5.0.

## [0.5.0] (11) – 2026-10-07

### Added

- Phone direction on the map: tap Locate to show a compass cone around your location dot.
  It stays visible when panning or opening a station, and tracking pauses in the background.
  Compass readings are smoothed to reduce wobble and turn naturally when crossing north.
- Reorder saved stations: hold a saved station until it lifts, then drag it to a new place.
  The order is saved on your phone. Screen readers also offer Move up and Move down actions.
- Saved and recent stations show how far away they are in the search sheet.

### Changed

- Confirmations in Settings and error-report messages use themed dialogs that match the app
  on both platforms.
- Loading placeholders share one shimmer animation and use native gradients, as do the edge
  fades in the station sheet, reducing rendering work on Android.
- Saved station lists render rows in batches for smoother scrolling with many saved stations.
- Faster location acquisition on launch and when tapping Locate reuses recent phone positions.
  If a quick request takes too long, it also tries high-accuracy GPS. Stationary checks use
  high accuracy, and Locate can interrupt one to get a quick position.
- Nearby reuses a recent position without starting camera following or enabling the compass cone.
- Search prepares distances from the first location fix and refreshes them as the sheet starts
  opening, before its lists become visible.
- Reduced animation overhead on Android while opening and scrolling sheets.

### Fixed

- Location acquisition waits through temporary iOS inactivity caused by permission dialogs,
  so granting permission does not cancel the pending request.
- Returning to the app clears an outdated location dot while a fresh position is acquired.
- Compass smoothing stays consistent after a period of stillness.
- Low-quality compass readings hide the cone until calibration recovers.

## [0.4.1] (10) – 2026-10-05

### Changed

- Station data loads in batches to keep the app responsive while preparing the map and search.
- Search and station sheets render long lists more efficiently for smoother scrolling.
- The map re-renders less when opening stations and using Nearby.
- Recently viewed departures and arrivals stay available when switching between stations, with
  fresh boards reused until their next scheduled refresh.

### Fixed

- Map style previews no longer show an old or incorrect image after an Android app update.

## [0.4.0] (9) – 2026-10-04

### Added

- Departures near me: tap Nearby at the bottom left of the map to open the closest train
  station's live departures.
- Switch between the three nearest train stations from the station sheet, with distances shown.

### Changed

- Cached map tiles stay fresh for longer, reducing repeat downloads.
- App preferences are stored together, with existing settings carried over automatically.
- Location tracking confirms stillness from consecutive nearby fixes instead of GPS speed.

### Fixed

- The map retries a failed initial load when the connection returns.
- Entering Nearby opens departures without discarding previously loaded board tabs.
- Live boards refresh using the server's time, so an incorrect phone clock does not delay updates.
- Background station updates no longer replace the file the map is currently using.
- Android loading skeletons stop their animations when removed from the screen.

## [0.3.2] (8) – 2026-10-02

### Changed

- Opening a station from the map, search, nearby stations or a shared link centers the map on it
  again, zoomed in as before 0.3.0, just above the station sheet.
- Android builds include only ARM32 (`armeabi-v7a`) and ARM64 (`arm64-v8a`), leaving out the Intel
  architectures to make the uploaded bundle smaller. Google Play serves each phone only its own.

### Fixed

- On Android phones whose window height leaves out the navigation bar, the open search sheet's
  lists ended above the bottom of the screen. They now take the sheet's measured height.

## [0.3.1] (7) – 2026-10-02

### Fixed

- On Android, the search sheet sometimes scrolled only a little until Show all was tapped, leaving
  the end of the lists below the screen. The lists now take the open sheet's height.

## [0.3.0] (6) – 2026-10-02

### Added

- A What's new sheet shows the release highlights once after updating, following the welcome
  sheet on a new install.
- Live foreground position updates: fresh fixes every 5 seconds while moving or uncertain, and
  every 30 seconds after a minute of reliable stillness. The location dot animates between fixes.
- Locate enables camera following. Panning or opening a station stops it, and opening a station
  leaves the camera in place. The selected station stays open as the user moves.

### Changed

- Opening a station from the map, search, nearby stations or a shared link keeps the current
  map position and zoom.
- Metro and tram sheets hide train-only actions, live-board placeholders and visit stats.
  Metro and tram stops now appear in recent stations too.
- Departures and arrivals refresh according to the age of the API snapshot, avoiding an extra
  30-second wait for data that was already old when received. Requests bypass the phone's cache.
- Search refreshes distance and ranking at most every 30 seconds after meaningful movement,
  only while visible. Opening search or changing the query uses the latest position immediately.
- Location acquisition stops between fixes and when the app leaves the foreground. Locate and
  periodic updates share pending acquisition, and old GPS fixes are not used as live positions.

### Fixed

- Search and station sheet headers stay pinned while scrolling or dragging the sheet.
- Locate keeps its requested zoom when a location fix and camera update arrive together.

## [0.2.1] (5) – 2026-09-30

### Added

- The app's error screen includes the exception, JavaScript and React component stacks, app
  version/build, and device details when reporting a problem. The full report can also be shared.

### Fixed

- The app no longer opens on "Something went wrong" when Location Services are off or location
  permission was denied ([#58](https://github.com/R4ULtv/rail-radar/issues/58)).

## [0.2.0] (4) – 2026-09-29

### Added

- The map is blurred under the status bar, like Apple Maps, so the clock and icons stay legible.
  Android gets a plain scrim.
- Loading skeletons for the station sections that load late.

### Changed

- Faster: the React Compiler is on, the board, map and search re-render less, the stations are
  bundled minified and preloaded while the map is idle, the search index is built in short
  batches, and station details wait until the map settles. The Android release build is shrunk
  with R8.
- Error and empty states are centered, with an icon and a centered Try again button. A station
  that fails to show keeps its name in the sheet header.
- Stale live trains are marked with a notice like the station info above them; online, tapping it
  loads the trains again.
- Delays of an hour or more are shown in hours.
- Visual polish: shadows on the map sheets, fading sheet headers, a divider between the grouped
  map buttons, list separators inset to the row titles, train rows separated like the other
  lists, a visible popularity bar track and a muted dash for unknown platforms.
- Settings match the other sheets: icons sized like the station icons, destructive rows in red,
  external rows marked with ↗, and the Mapbox telemetry note as a footer.
- Trending shows one visitor count per station.
- The app no longer says it's free, only open source.

### Fixed

- Offline, switching between departures and arrivals no longer loses the trains already received.
- Selected stations stay clear of the station sheet, above the map's center.
- Train status strips no longer touch the sheet's edge.
- Recent stations are saved without blocking the app.

## [0.1.2] (3) – 2026-09-28

Built from `a6bbaca`.

### Added

- A release command that updates the app version, Android and iOS build numbers, and changelog
  together.

### Changed

- Search and station sheets open to fit their content. The map stays interactive until a sheet
  reaches the top of the screen, and the settings button fades as a sheet approaches it.
- Map control icons are smaller, and the controls fade away when the map style sheet opens.
- Sheet headers and spacing are consistent, with clearer search errors and empty states.
- The first-launch welcome thanks beta testers and highlights what the app adds to the website.

## [0.1.1] (2) – 2026-09-27

Built from `c10602e`.

### Added

- Station links shared from the website open straight into the app, on the station's sheet.

### Changed

- Prepared for Google Play: release builds are signed with the upload key, and unused Android
  permissions are removed.

## [0.1.0] (1) – 2026-09-26

Built from `f90d2b2`. First build.

### Added

- Map of 22,000+ stations across 14 countries, with the railway lines, in light and dark.
- Station sheet with live departures and arrivals, operator logos, photos, visit stats,
  expandable notices and a Share button.
- On-device station search that works offline, ranks saved and recent stations first and shows
  the distance to each result.
- Unlimited saved stations and the last 10 opened stations.
- Trending stations of the week.
- Simple or street map, and a native location puck with a locate button and compass.
- Settings with map style, local data controls, privacy info and map credits.
- Welcome sheet on first launch.
- Offline, request error and crash handling.

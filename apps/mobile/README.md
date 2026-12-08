# Rail Radar for iOS and Android

Rail Radar's European railway map as a native app: every station on the map, its live
departures and arrivals a tap away, line diagrams, and a search that works even without a
connection.

## Get the app

The app isn't in the App Store or Google Play yet. To try it now, sign up at
**[railradar24.com/app](https://www.railradar24.com/app)**:

- **Android:** join the closed beta on Google Play. Leave the email of your Google account and
  you'll get an invite link and a promo code, so the beta is free.
- **iPhone:** join the waitlist to get an email when the iPhone app is available.

The public release will be a paid app (€3). Buying it supports the project and keeps the website
free for everyone at [railradar24.com](https://www.railradar24.com). If you're testing the beta,
keep it installed until launch and report anything that looks wrong from the app's settings.

What's new in each version is in the [changelog](./CHANGELOG.md).

## Features

- **Live departures and arrivals.** Tap a station to see its trains with their operators' logos,
  updated every 30 seconds, wherever the official sources provide them.
- **26,000+ stations across 16 countries**, the same coverage as the website, with the railway
  lines drawn on the map and an optional metro and light rail layer.
- **Line diagrams.** Metro, light rail and tram lines show their stops in travel order, with
  branches, typical service hours and the next stop towards your destination.
- **Connections.** Each station lists the stops a short walk away in the same hub, such as the
  metro under a main station, followed by the nearest other stations.
- **Instant search, even offline.** Every station is stored on the phone, and results appear from
  the first letter, with saved and recent stations first and nearby stations before distant ones.
- **Your stations, one tap away.** Save any number of stations and lines, and find the last 10
  you opened in the search.
- **Trending stations** of the week, ranked by unique visitors.
- **Live position** with a compass cone showing where your phone is pointing.
- **Station details** with photos and visit stats, and a Share button that sends a link to the
  station's page on the website.
- **Two maps, light and dark.** A simple map that keeps the railway in front, or Mapbox's street
  map, following the system appearance or set in the settings.
- **Private by design.** No account. The location is only used on the device to show you on the
  map and sort stations by distance, and Mapbox's telemetry is turned off.

## Development

The app is built with Expo SDK 55 and React Native 0.83 (New Architecture), with
`@rnmapbox/maps` 10.3.5 for the map, HeroUI Native with Uniwind for the UI, and Gorhom Bottom
Sheet for the sheets. It's pinned to Expo SDK 55 so it builds with Xcode 26.3; SDK 56 and 57
need Xcode 26.4 or newer.

### Setup

Copy `.env.example` to `.env.local` and set `EXPO_PUBLIC_MAPBOX_TOKEN` to a **public** Mapbox
token (`pk.…`) that is allowed for native mobile requests.

The Mapbox SDK downloads without a secret token. If a build returns HTTP 401 while fetching
Mapbox artifacts, create a secret token with the `DOWNLOADS:READ` scope and put it in
`~/.netrc` for iOS and in `~/.gradle/gradle.properties` as `MAPBOX_DOWNLOADS_TOKEN` for
Android, never in the repository.

### Run

From the repository root, run `pnpm install`, then:

```sh
pnpm --filter mobile ios
pnpm --filter mobile android
```

Android builds need JDK 17 and `ANDROID_HOME` set to the Android SDK:

```sh
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME="$HOME/Library/Android/sdk"
```

These commands build a development app; Expo Go can't run Mapbox's native module. Once it's
installed, `pnpm --filter mobile start` serves JavaScript changes. Native dependency or app config
changes need a new build.

For Google Play releases, version bumps, diagnosing error reports, the source layout and
keeping the app in sync with the web, see [DEVELOPMENT.md](./DEVELOPMENT.md).

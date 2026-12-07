import { getCountry } from "@repo/data/countries";
import type { Station } from "@repo/data/types";
import * as Clipboard from "expo-clipboard";
import { Image } from "expo-image";
import { useThemeColor } from "heroui-native/hooks";
import { ListGroup } from "heroui-native/list-group";
import { Separator } from "heroui-native/separator";
import { Surface } from "heroui-native/surface";
import BarChart from "lucide-react-native/icons/chart-no-axes-column";
import Footprints from "lucide-react-native/icons/footprints";
import Images from "lucide-react-native/icons/images";
import Info from "lucide-react-native/icons/info";
import MapPin from "lucide-react-native/icons/map-pin";
import TrendingUp from "lucide-react-native/icons/trending-up";
import { memo, type ReactNode } from "react";
import { AccessibilityInfo, Alert, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { ScrollView } from "react-native-gesture-handler";
import { withUniwind } from "uniwind";

import { CountryFlag } from "@/components/country-flag";
import { StationLines } from "@/components/line-list";
import { Skeleton } from "@/components/skeleton";
import { SectionTitle, StationSection, StationSectionSkeleton } from "@/components/station-list";
import {
  useNearbyStations,
  useStationPhotos,
  useStationStats,
  type StationPhoto,
  type StationStats,
} from "@/hooks/use-station-details";
import { useStationsById } from "@/hooks/use-stations-by-id";
import { USER_AGENT } from "@/lib/api";
import { haptics } from "@/lib/haptics";
import { formatDistance } from "@/lib/distance";
import { formatCount } from "@/lib/format";
import type { Line } from "@/lib/lines";
import { bugReportUrl, featureRequestUrl } from "@/lib/links";
import { nearbyStationCount, type NearbyStation } from "@/lib/stations";

const photoWidth = 240;
const photoHeight = 135;
const photoHeaders = { "User-Agent": USER_AGENT };
const nearbyStationsTitle = "Nearby stations";
const connectionsTitle = "Connections";

// expo-image caches the full-size photos and decodes them at the thumbnail's size.
const StyledImage = withUniwind(Image);

function renderNearbyDistance(nearby: NearbyStation) {
  return (
    <Text className="text-sm text-muted" style={styles.tabularNums}>
      {formatDistance(nearby.distance)}
    </Text>
  );
}

function renderWalkDistance(connection: NearbyStation) {
  // Measured between map points, not entrances, so to the nearest 10 m like the web.
  const meters = Math.max(10, Math.round((connection.distance * 1000) / 10) * 10);
  return (
    <Text className="text-sm text-muted" style={styles.tabularNums}>
      {meters} m
    </Text>
  );
}

function photoCredit({ attribution }: StationPhoto) {
  return [attribution?.author, attribution?.license].filter(Boolean).join(" · ");
}

/** Two thumbnails with their credit, while the photos load. */
function StationPhotosSkeleton({ mutedColor }: { mutedColor: string }) {
  return (
    <View className="mt-5" accessibilityLabel="Loading photos">
      <SectionTitle icon={<Images size={14} color={mutedColor} />}>Photos</SectionTitle>
      <View
        importantForAccessibility="no-hide-descendants"
        className="flex-row overflow-hidden"
        style={[styles.photoScroll, styles.photoRow]}
      >
        {[0, 1].map((index) => (
          <View key={index} style={{ width: photoWidth }}>
            <Skeleton className="rounded-2xl" style={styles.photo} />
            <View className="mt-1 h-4 justify-center px-1">
              <Skeleton className="h-3 w-32 rounded-full" />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

function StationPhotos({ photos, mutedColor }: { photos: StationPhoto[]; mutedColor: string }) {
  if (photos.length === 0) return null;

  return (
    <View className="mt-5">
      <SectionTitle icon={<Images size={14} color={mutedColor} />}>Photos</SectionTitle>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.photoScroll}
        contentContainerStyle={styles.photoRow}
      >
        {photos.map((photo) => {
          const sourceUrl = photo.attribution?.sourceUrl;
          return (
            <Pressable
              key={photo.key}
              accessibilityRole={sourceUrl ? "link" : "image"}
              accessibilityLabel={photo.alt}
              accessibilityHint={sourceUrl ? "Opens where the photo comes from" : undefined}
              disabled={!sourceUrl}
              style={{ width: photoWidth }}
              onPress={() => {
                if (sourceUrl) void Linking.openURL(sourceUrl);
              }}
            >
              <StyledImage
                source={{ uri: photo.url, headers: photoHeaders }}
                accessibilityIgnoresInvertColors
                cachePolicy="memory-disk"
                contentFit="cover"
                recyclingKey={photo.key}
                transition={150}
                className="rounded-2xl bg-default"
                style={styles.photo}
              />
              <Text className="mt-1 px-1 text-xs text-muted" numberOfLines={1}>
                {photoCredit(photo)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function PopularityTitle({ mutedColor }: { mutedColor: string }) {
  return (
    <SectionTitle icon={<BarChart size={14} color={mutedColor} />}>
      Popularity (last 7 days)
    </SectionTitle>
  );
}

/** Laid out like most stations' popularity: the visits, then how they compare with the #1. */
function StationPopularitySkeleton({ mutedColor }: { mutedColor: string }) {
  return (
    <View className="mt-5" accessibilityLabel="Loading popularity">
      <PopularityTitle mutedColor={mutedColor} />
      <Surface
        variant="secondary"
        className="gap-3 rounded-3xl p-4"
        importantForAccessibility="no-hide-descendants"
      >
        {/* Each line as tall as its text. */}
        <View className="h-5 justify-center">
          <Skeleton className="h-3.5 w-52 rounded-full" />
        </View>
        <View className="gap-2">
          <View className="h-4 justify-center">
            <Skeleton className="h-3 w-60 rounded-full" />
          </View>
          <Skeleton className="h-1.5 rounded-full" />
        </View>
      </Surface>
    </View>
  );
}

function StationPopularity({
  stats,
  mutedColor,
  successColor,
}: {
  stats: StationStats | null;
  mutedColor: string;
  successColor: string;
}) {
  if (!stats) return null;
  const { station, topStation, comparison } = stats;

  return (
    <View className="mt-5">
      <PopularityTitle mutedColor={mutedColor} />
      <Surface variant="secondary" className="gap-3 rounded-3xl p-4">
        {!station ? (
          // Like the web, rather than leaving out the section the skeleton made room for.
          <Text className="text-sm text-muted">No visit data available</Text>
        ) : (
          <>
            {comparison.isTopStation ? (
              <View className="flex-row items-center gap-2">
                <TrendingUp size={16} color={successColor} />
                <Text className="text-sm font-medium text-foreground">#1 trending station</Text>
              </View>
            ) : null}
            <Text className="text-sm text-foreground">
              <Text className="font-semibold">{formatCount(station.uniqueVisitors)}</Text> unique
              visitors · {formatCount(station.visits)} visits
            </Text>
            {topStation && comparison.percentage !== null && !comparison.isTopStation ? (
              <View className="gap-2">
                <Text className="text-xs text-muted">
                  {comparison.percentage.toFixed(1)}% of the visitors of the week's #1,{" "}
                  {topStation.stationName}.
                </Text>
                <View className="h-1.5 overflow-hidden rounded-full bg-surface-tertiary">
                  <View
                    className="h-full rounded-full bg-success"
                    style={{ width: `${Math.min(comparison.percentage, 100)}%` }}
                  />
                </View>
              </View>
            ) : null}
          </>
        )}
      </Surface>
    </View>
  );
}

export function AboutRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ListGroup.Item>
      <ListGroup.ItemContent>
        <ListGroup.ItemDescription>{label}</ListGroup.ItemDescription>
      </ListGroup.ItemContent>
      <ListGroup.ItemSuffix>{children}</ListGroup.ItemSuffix>
    </ListGroup.Item>
  );
}

/** Hold anywhere on the row to copy, with haptic feedback and an accessible activation action. */
function CopyAboutRow({ label, value }: { label: string; value: string }) {
  async function copy() {
    try {
      await Clipboard.setStringAsync(value);
      haptics.tap();
      AccessibilityInfo.announceForAccessibility(`${label} copied`);
    } catch {
      haptics.error();
      Alert.alert("Couldn't copy", "Please try again.");
    }
  }

  return (
    <ListGroup.Item
      accessibilityRole="button"
      accessibilityLabel={`Copy ${label.toLowerCase()}`}
      accessibilityValue={{ text: value }}
      accessibilityHint="Copies to the clipboard."
      accessibilityActions={[{ name: "activate" }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "activate") void copy();
      }}
      className="active:bg-surface-tertiary"
      delayLongPress={500}
      onLongPress={() => void copy()}
    >
      <ListGroup.ItemContent>
        <ListGroup.ItemDescription>{label}</ListGroup.ItemDescription>
      </ListGroup.ItemContent>
      <ListGroup.ItemSuffix>
        <Text className="text-sm text-foreground" style={styles.tabularNums}>
          {value}
        </Text>
      </ListGroup.ItemSuffix>
    </ListGroup.Item>
  );
}

function StationAbout({ station, mutedColor }: { station: Station; mutedColor: string }) {
  const country = getCountry(station.id, { format: "name" });

  return (
    <View className="mt-5">
      <SectionTitle icon={<Info size={14} color={mutedColor} />}>About</SectionTitle>
      {/* Clipped, so the pressed row keeps the rounded corners. */}
      <ListGroup variant="secondary" className="overflow-hidden">
        {country ? (
          <AboutRow label="Country">
            <View className="flex-row items-center gap-2">
              <CountryFlag stationId={station.id} />
              <Text className="text-sm text-foreground">{country}</Text>
            </View>
          </AboutRow>
        ) : null}
        {country ? <Separator className="mx-4" /> : null}
        {station.geo ? (
          <>
            <CopyAboutRow
              label="Coordinates"
              value={`${station.geo.lat.toFixed(6)}, ${station.geo.lng.toFixed(6)}`}
            />
            <Separator className="mx-4" />
          </>
        ) : null}
        <CopyAboutRow label="Station ID" value={station.id} />
      </ListGroup>
    </View>
  );
}

export function ReportLinks() {
  const links = [
    { label: "Report a problem", url: bugReportUrl },
    { label: "Request a feature", url: featureRequestUrl },
  ];

  return (
    <View className="mt-8 items-center gap-2 px-4">
      <View className="flex-row items-center">
        {links.map(({ label, url }, index) => (
          <View key={url} className="flex-row items-center">
            {index > 0 ? <Text className="mx-1.5 text-xs text-muted">·</Text> : null}
            <Pressable
              accessibilityRole="link"
              hitSlop={8}
              onPress={() => void Linking.openURL(url)}
            >
              <Text className="text-xs text-muted">{label}</Text>
            </Pressable>
          </View>
        ))}
      </View>
      <Text className="text-center text-xs text-muted">
        Rail Radar is open source. Reports from users help improve station and live-train data.
      </Text>
    </View>
  );
}

interface StationDetailsProps {
  station: Station;
  /** Details are only loaded while the sheet is open. */
  isOpen: boolean;
  stationsUrl: string | null;
  onSelectStation: (station: Station) => void;
  onSelectLine: (line: Line) => void;
  /** Where the first few lines end, for a stop's sheet to peek down to. */
  onLinesBottomChange?: (bottom: number) => void;
}

/** Everything about the station besides its live trains: lines, photos, nearby stations, stats. */
export const StationDetails = memo(function StationDetails({
  station,
  isOpen,
  stationsUrl,
  onSelectStation,
  onSelectLine,
  onLinesBottomChange,
}: StationDetailsProps) {
  const [mutedColor, successColor] = useThemeColor(["muted", "success"]);
  // Visits are counted when a live board loads, so only train stations have any.
  const hasStats = station.type === "rail";
  const photos = useStationPhotos(station, isOpen);
  const stats = useStationStats(station.id, isOpen && hasStats);
  const nearby = useNearbyStations(station, stationsUrl);
  const stationsById = useStationsById(stationsUrl);

  // Each section keeps its place with a skeleton while it loads, so the sheet doesn't jump.
  return (
    <View className="px-4">
      {/* Bundled with the app, so it's there at once and comes first. */}
      <StationLines
        station={station}
        stationsById={stationsById}
        onSelectLine={onSelectLine}
        onPeekBottomChange={onLinesBottomChange}
      />
      {photos.isLoading ? (
        <StationPhotosSkeleton mutedColor={mutedColor} />
      ) : (
        <StationPhotos photos={photos.photos} mutedColor={mutedColor} />
      )}
      {nearby.isLoading ? (
        <StationSectionSkeleton
          title={nearbyStationsTitle}
          icon={MapPin}
          count={nearbyStationCount}
          hasSuffix
        />
      ) : (
        <>
          {/* Stations in the same hub, such as the metro stop under the station. */}
          <StationSection
            title={connectionsTitle}
            icon={Footprints}
            stations={nearby.connections}
            renderSuffix={renderWalkDistance}
            showLines
            onSelect={onSelectStation}
          />
          <StationSection
            title={nearbyStationsTitle}
            icon={MapPin}
            stations={nearby.nearby}
            renderSuffix={renderNearbyDistance}
            // Which lines each stop has, to tell the stops apart, and a change from a train.
            showLines
            onSelect={onSelectStation}
          />
        </>
      )}
      {!hasStats ? null : stats.isLoading ? (
        <StationPopularitySkeleton mutedColor={mutedColor} />
      ) : (
        <StationPopularity
          stats={stats.value}
          mutedColor={mutedColor}
          successColor={successColor}
        />
      )}
      <StationAbout station={station} mutedColor={mutedColor} />
      <ReportLinks />
    </View>
  );
});

const styles = StyleSheet.create({
  photoScroll: { marginHorizontal: -16 },
  photoRow: { gap: 10, paddingHorizontal: 16 },
  photo: { width: photoWidth, height: photoHeight },
  tabularNums: { fontVariant: ["tabular-nums"] },
});

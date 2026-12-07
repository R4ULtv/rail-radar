import { Link } from "@tanstack/react-router";
import { SquareMIcon, TrainFrontIcon, TramFrontIcon } from "lucide-react";
import { cn } from "@repo/ui/lib/utils";
import { LineBadge } from "@/components/line-badge";
import type { StationConnection } from "@/lib/station-data.server";
import { stationPageLinkProps } from "@/lib/station-prerender";

const icons = {
  rail: TrainFrontIcon,
  metro: SquareMIcon,
  light: TramFrontIcon,
  freight: TrainFrontIcon,
};

function formatWalk(km: number): string {
  // Distances run between map points, not entrances, so round to a useful precision.
  return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`;
}

/** Stations in the same hub: a short walk away, such as the metro stop under the station. */
export function StationConnections({
  stations,
  className,
}: {
  stations: StationConnection[];
  className?: string;
}) {
  if (stations.length === 0) return null;

  return (
    <section className={cn("flex flex-col gap-3", className)}>
      <h2 className="text-sm font-medium text-muted-foreground">Connections</h2>
      <ul className="flex flex-col gap-1">
        {stations.map((station) => {
          const Icon = icons[station.type];
          const content = (
            <>
              <span className="flex min-w-0 items-center gap-2">
                <Icon className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
                <span className="truncate">{station.name}</span>
                {station.lines.length > 0 && (
                  <span className="flex shrink-0 items-center gap-1">
                    {station.lines.map((line) => (
                      <LineBadge key={line.id} line={line} size="xs" />
                    ))}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {formatWalk(station.distance)}
              </span>
            </>
          );
          const linkClass =
            "group -mx-3 flex items-center justify-between gap-2 rounded-2xl px-3 py-2 text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/30";

          return (
            <li key={station.id}>
              {station.type === "rail" ? (
                <Link
                  to="/station/$id"
                  params={{ id: station.id }}
                  {...stationPageLinkProps(station)}
                  className={linkClass}
                >
                  {content}
                </Link>
              ) : (
                <Link
                  to="/"
                  search={{
                    station: station.id,
                    lat: station.geo.lat,
                    lng: station.geo.lng,
                    zoom: 16,
                  }}
                  className={linkClass}
                >
                  {content}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

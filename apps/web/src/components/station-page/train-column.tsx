"use client";

import type { Train } from "@repo/data";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@repo/ui/components/card";
import { ToggleGroup, ToggleGroupItem } from "@repo/ui/components/toggle-group";
import { cn } from "@repo/ui/lib/utils";
import { TrainRow, TrainRowSkeleton } from "@/components/train-row";
import { EmptyTrainBoard, TrainBoardNotice } from "@/components/train-board-notice";
import { ArrowDownLeftIcon, ArrowUpRightIcon } from "lucide-react";

import { UpdatedStatus } from "@/components/updated-status";

interface TrainColumnProps {
  title: string;
  type: "arrivals" | "departures";
  trainData: Train[] | null;
  info: string | null;
  isLoading: boolean;
  isValidating: boolean;
  error: string | null;
  lastUpdated: Date | null;
  onRetry: () => void;
  showTypeToggle?: boolean;
  onTypeChange?: (type: "arrivals" | "departures") => void;
  arrivalsDisabled?: boolean;
  unavailableMessage?: string;
  className?: string;
  typeToggleClassName?: string;
}

export function TrainColumn({
  title,
  type,
  trainData,
  info,
  isLoading,
  isValidating,
  error,
  lastUpdated,
  onRetry,
  showTypeToggle,
  onTypeChange,
  arrivalsDisabled = false,
  unavailableMessage,
  className,
  typeToggleClassName,
}: TrainColumnProps) {
  const hasSnapshot = trainData !== null;
  const Icon = type === "departures" ? ArrowUpRightIcon : ArrowDownLeftIcon;

  return (
    <Card
      className={cn(
        "flex h-full flex-col gap-4 rounded-none pt-4 pb-0 shadow-none ring-0 md:rounded-4xl md:py-4 md:shadow-md md:ring-1",
        className,
      )}
    >
      <CardHeader className="px-4">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Icon className="size-4" />
            {title}
          </CardTitle>
          {showTypeToggle && onTypeChange && (
            <ToggleGroup
              value={[type]}
              onValueChange={(value) => {
                const selected = value[0];
                if (selected) onTypeChange(selected as "arrivals" | "departures");
              }}
              size="sm"
              variant="outline"
              spacing={0}
              className={typeToggleClassName}
            >
              <ToggleGroupItem
                value="departures"
                aria-label="Departures"
                className="gap-1 px-2 py-1 h-7 text-xs"
              >
                <ArrowUpRightIcon className="size-3.5" />
                <span className={type === "departures" ? "" : "hidden"}>Departures</span>
              </ToggleGroupItem>
              <ToggleGroupItem
                value="arrivals"
                disabled={arrivalsDisabled}
                aria-label={arrivalsDisabled ? "Arrivals (coming soon)" : "Arrivals"}
                className="gap-1 px-2 py-1 h-7 text-xs"
              >
                <ArrowDownLeftIcon className="size-3.5" />
                <span className={type === "arrivals" ? "" : "hidden"}>Arrivals</span>
              </ToggleGroupItem>
            </ToggleGroup>
          )}
        </div>
        <CardDescription>
          <UpdatedStatus
            isLoading={isLoading}
            isValidating={isValidating && !error}
            lastUpdated={lastUpdated}
          />
        </CardDescription>
      </CardHeader>
      <CardContent className="flex-1 px-0 overflow-auto">
        {unavailableMessage ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground">
            {unavailableMessage}
          </div>
        ) : !hasSnapshot && error ? (
          <TrainBoardNotice hasSnapshot={false} isValidating={isValidating} onRetry={onRetry} />
        ) : !hasSnapshot && isLoading ? (
          <div>
            {Array.from({ length: 5 }).map((_, i) => (
              <TrainRowSkeleton key={i} />
            ))}
          </div>
        ) : !hasSnapshot ? null : (
          <>
            {error && (
              <TrainBoardNotice hasSnapshot isValidating={isValidating} onRetry={onRetry} />
            )}
            {trainData.length === 0 ? (
              <EmptyTrainBoard type={type} info={info} hasError={Boolean(error)} />
            ) : (
              <div>
                {trainData.map((train) => (
                  <TrainRow
                    key={`${train.trainNumber}-${train.scheduledTime}-${train.platform}`}
                    train={train}
                    type={type}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * Short link for QR codes on trains and platforms: opens the map on the closest station with a
 * live board. A path rather than a query on `/`, so the Android app can claim it as an App Link.
 */
export const Route = createFileRoute("/nearby")({
  beforeLoad: () => {
    throw redirect({ to: "/", search: { nearby: true }, statusCode: 302 });
  },
});

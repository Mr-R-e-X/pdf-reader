import { queryOptions } from "@tanstack/react-query";
import { fetchReadingRate, fetchStatsDetail, fetchStatsSummary } from "@/lib/api";

/** The viewer's IANA time zone; stats are bucketed into their local days. */
export function localTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

export function statsSummaryQuery(tz = localTimeZone()) {
  return queryOptions({
    queryKey: ["stats-summary", tz],
    queryFn: ({ signal }) => fetchStatsSummary(tz, signal),
  });
}

export function statsDetailQuery(tz = localTimeZone(), weeks = 26) {
  return queryOptions({
    queryKey: ["stats-detail", tz, weeks],
    queryFn: ({ signal }) => fetchStatsDetail(tz, weeks, signal),
  });
}

export function readingRateQuery() {
  return queryOptions({
    queryKey: ["reading-rate"],
    queryFn: ({ signal }) => fetchReadingRate(signal),
    staleTime: 10 * 60_000,
  });
}

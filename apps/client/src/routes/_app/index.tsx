import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import ActivityCalendar from "@/components/activity-calendar";
import { PageContentNarrow } from "@/components/app-shell";
import { ErrorMessage } from "@/components/ui/error-message";
import { Skeleton } from "@/components/ui/skeleton";
import type { CalendarDay, NotebookHighlight } from "@/lib/api";
import { cn } from "@/lib/utils";
import { allHighlightsQuery } from "@/queries/highlights";
import { statsSummaryQuery } from "@/queries/stats";
import ContinueReading from "./-components/continue-reading";
import DashboardTopRow from "./-components/dashboard-top-row";
import Greeting from "./-components/greeting";
import HighlightToRevisit from "./-components/highlight-to-revisit";

export const Route = createFileRoute("/_app/")({
  head: () => ({ meta: [{ title: "Margin" }] }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(statsSummaryQuery()),
      context.queryClient.ensureQueryData(allHighlightsQuery()),
    ]).catch(() => undefined),
  component: Dashboard,
});

function Dashboard() {
  const { user, isAdmin } = Route.useRouteContext();
  const summary = useQuery(statsSummaryQuery());
  const highlights = useQuery(allHighlightsQuery());

  return (
    <PageContentNarrow>
      <DashboardTopRow user={user} isAdmin={isAdmin} />

      {summary.status === "pending" ? (
        <div className="flex flex-col gap-6">
          <Skeleton className="h-14 w-3/4" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : null}

      {summary.status === "error" ? (
        <ErrorMessage message={summary.error.message} onRetry={() => void summary.refetch()} />
      ) : null}

      {summary.status === "success" ? (
        <>
          <Greeting name={user.name} />
          <ContinueReading item={summary.data.continue} />
          <DashboardActivity
            days={summary.data.calendar.days}
            highlights={highlights.status === "success" ? highlights.data.highlights : []}
          />
        </>
      ) : null}
    </PageContentNarrow>
  );
}

type DashboardActivityProps = {
  days: CalendarDay[];
  highlights: NotebookHighlight[];
};

/**
 * Calendar and a highlight to revisit, side by side. Whichever is alone
 * takes the full width (the calendar then becomes a single row of days).
 */
function DashboardActivity({ days, highlights }: DashboardActivityProps) {
  const hasReading = days.some((d) => d.minutes > 0);
  const hasHighlights = highlights.length > 0;
  if (!hasReading && !hasHighlights) return null;
  const both = hasReading && hasHighlights;

  return (
    <div className={cn("grid gap-10 pt-4 sm:gap-14 sm:pt-6", both && "sm:grid-cols-2")}>
      {hasReading ? (
        <section aria-labelledby="calendar-label">
          <p id="calendar-label" className="label mb-3">
            Last five weeks
          </p>
          <ActivityCalendar days={days} wide={!both} />
        </section>
      ) : null}
      {hasHighlights ? <HighlightToRevisit highlights={highlights} /> : null}
    </div>
  );
}

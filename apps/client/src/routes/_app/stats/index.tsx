import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import ActivityCalendar from "@/components/activity-calendar";
import { PageContentNarrow, PageHeader } from "@/components/app-shell";
import { ErrorMessage } from "@/components/ui/error-message";
import { Skeleton } from "@/components/ui/skeleton";
import type { StatsDetail } from "@/lib/api";
import { formatMinutes, numberToWords } from "@/lib/format";
import { statsDetailQuery } from "@/queries/stats";

const WEEKS = 26;

export const Route = createFileRoute("/_app/stats/")({
  head: () => ({ meta: [{ title: "Stats · Margin" }] }),
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(statsDetailQuery(undefined, WEEKS)).catch(() => undefined),
  component: Stats,
});

function Stats() {
  const detail = useQuery(statsDetailQuery(undefined, WEEKS));

  return (
    <PageContentNarrow>
      <PageHeader title="Stats" />
      {detail.status === "pending" ? (
        <div className="flex flex-col gap-6">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : null}
      {detail.status === "error" ? (
        <ErrorMessage message={detail.error.message} onRetry={() => void detail.refetch()} />
      ) : null}
      {detail.status === "success" ? <StatsBody data={detail.data} /> : null}
    </PageContentNarrow>
  );
}

function StatsBody({ data }: { data: StatsDetail }) {
  if (data.totals.minutes <= 0) {
    return (
      <p className="max-w-md text-fg-secondary">
        Nothing to show yet. Reading time is counted while a book is open and you’re turning pages,
        and appears here after your first session.
      </p>
    );
  }

  const readingDays = data.daily.filter((d) => d.minutes > 0).length;
  const weeks = data.weekly.slice(-12);
  const maxWeek = Math.max(1, ...weeks.map((w) => w.minutes));
  const maxDoc = Math.max(1, ...data.topDocuments.map((d) => d.minutes));
  const tod = timeOfDayParts(data.timeOfDay);
  const todTotal = Math.max(1, tod.morning + tod.afternoon + tod.evening + tod.night);
  const favourite = (Object.entries(tod) as Array<[keyof typeof tod, number]>).sort(
    (a, b) => b[1] - a[1],
  )[0]![0];

  return (
    <div className="flex flex-col gap-14">
      <p className="font-serif text-xl leading-[1.7] font-light text-fg-secondary sm:text-2xl">
        Over the last {numberToWords(WEEKS)} weeks you read for{" "}
        <b className="font-normal text-fg">{formatMinutes(data.totals.minutes)}</b> on{" "}
        <b className="font-normal text-fg">
          {readingDays} day{readingDays === 1 ? "" : "s"}
        </b>
        , mostly in the <b className="font-normal text-fg">{favourite}</b>. Your best streak is{" "}
        <b className="font-normal text-fg">
          {data.streak.best} day{data.streak.best === 1 ? "" : "s"}
        </b>
        .
      </p>

      <dl className="grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-4">
        <Figure label="Current streak" value={`${data.streak.current} d`} />
        <Figure label="Best streak" value={`${data.streak.best} d`} />
        <Figure label="Avg session" value={formatMinutes(data.averageSessionMinutes)} />
        <Figure label="Reading speed" value={`${Math.round(data.wordsPerMinute)} wpm`} />
      </dl>

      <section aria-labelledby="activity">
        <p id="activity" className="label mb-4">
          Last {WEEKS} weeks
        </p>
        <ActivityCalendar
          days={data.daily}
          className="max-w-none [&_ol]:grid-flow-col [&_ol]:grid-cols-none [&_ol]:grid-rows-7 [&_ol]:gap-1.5 [&_li]:size-3.5 [&>div]:max-w-[300px]"
        />
      </section>

      <section aria-labelledby="weekly">
        <p id="weekly" className="label mb-4">
          Minutes per week
        </p>
        <ol className="flex h-40 items-end gap-1.5">
          {weeks.map((w) => (
            <li
              key={w.weekStart}
              className="flex h-full flex-1 flex-col justify-end"
              title={`Week of ${w.weekStart}: ${formatMinutes(w.minutes)}`}
            >
              <span
                className="block min-h-0.5 rounded-t-sm bg-accent/70"
                style={{ height: `${(w.minutes / maxWeek) * 100}%` }}
              />
            </li>
          ))}
        </ol>
        <div className="mt-2 flex justify-between text-xs text-fg-muted">
          <span>{weeks[0]?.weekStart}</span>
          <span>This week</span>
        </div>
      </section>

      <div className="grid gap-14 sm:grid-cols-2">
        <section aria-labelledby="by-document">
          <p id="by-document" className="label mb-4">
            Time by document
          </p>
          <ul className="flex flex-col gap-3">
            {data.topDocuments.map((d) => (
              <li key={d.documentId}>
                <div className="mb-1 flex justify-between gap-4 text-sm">
                  <span className="truncate font-serif">{d.title}</span>
                  <span className="shrink-0 text-fg-muted tabular-nums">
                    {formatMinutes(d.minutes)}
                  </span>
                </div>
                <span className="block h-1 rounded-full bg-soft">
                  <span
                    className="block h-full rounded-full bg-accent"
                    style={{ width: `${(d.minutes / maxDoc) * 100}%` }}
                  />
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="time-of-day">
          <p id="time-of-day" className="label mb-4">
            Time of day
          </p>
          <ul className="flex flex-col gap-3">
            {(["morning", "afternoon", "evening", "night"] as const).map((part) => (
              <li key={part}>
                <div className="mb-1 flex justify-between text-sm capitalize">
                  <span>{part}</span>
                  <span className="text-fg-muted tabular-nums">
                    {Math.round((tod[part] / todTotal) * 100)}%
                  </span>
                </div>
                <span className="block h-1 rounded-full bg-soft">
                  <span
                    className="block h-full rounded-full bg-accent"
                    style={{ width: `${(tod[part] / todTotal) * 100}%` }}
                  />
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** Morning 5–12, afternoon 12–17, evening 17–22, night 22–5 (local hours). */
function timeOfDayParts(hours: StatsDetail["timeOfDay"]) {
  const parts = { morning: 0, afternoon: 0, evening: 0, night: 0 };
  for (const { hour, minutes } of hours) {
    if (hour >= 5 && hour < 12) parts.morning += minutes;
    else if (hour >= 12 && hour < 17) parts.afternoon += minutes;
    else if (hour >= 17 && hour < 22) parts.evening += minutes;
    else parts.night += minutes;
  }
  return parts;
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="label mb-1">{label}</dt>
      <dd className="font-serif text-2xl">{value}</dd>
    </div>
  );
}

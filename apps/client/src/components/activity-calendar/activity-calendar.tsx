import { Tooltip } from "@base-ui/react/tooltip";
import type { CalendarDay } from "@/lib/api";
import { formatMinutes } from "@/lib/format";
import { cn } from "@/lib/utils";

const LEVELS = ["bg-soft", "bg-accent/30", "bg-accent/55", "bg-accent/80", "bg-accent"];

function level(minutes: number) {
  if (minutes <= 0) return 0;
  if (minutes < 15) return 1;
  if (minutes < 30) return 2;
  if (minutes < 60) return 3;
  return 4;
}

type ActivityCalendarProps = {
  /** Oldest first; the last day is today. */
  days: CalendarDay[];
  /** Spread the 7 columns across the full width (same dot size and height). */
  wide?: boolean;
  className?: string;
};

/** Soft dot calendar, seven columns; today is ringed. Hover a dot for its day. */
export default function ActivityCalendar({ days, wide = false, className }: ActivityCalendarProps) {
  // Average over the days you actually read, not every day in the range.
  const readDays = days.filter((d) => d.minutes > 0);
  const averageMinutes = readDays.length
    ? readDays.reduce((sum, d) => sum + d.minutes, 0) / readDays.length
    : 0;

  return (
    // `wide` applies from tablet width up; phones keep the 7-column grid.
    <div className={cn("max-w-[300px]", wide && "sm:max-w-none", className)}>
      <Tooltip.Provider delay={80} closeDelay={0}>
        <ol
          className={cn(
            "grid grid-cols-7 gap-2",
            // Wide: same dot size and rows as the grid, columns spread across
            // the full width (same height as the compact calendar).
            wide && "sm:grid-cols-[repeat(7,2.25rem)] sm:justify-between",
          )}
        >
          {days.map((day, i) => {
            const today = i === days.length - 1;
            const label = today ? "Today" : longDate(day.date);
            const value = day.minutes > 0 ? formatMinutes(day.minutes) : "—";
            return (
              <Tooltip.Root key={day.date}>
                <Tooltip.Trigger
                  render={<li />}
                  aria-label={`${label}: ${day.minutes > 0 ? value : "no reading"}`}
                  className={cn(
                    "aspect-square cursor-default rounded-full transition-transform duration-150 ease-standard hover:scale-110",
                    LEVELS[level(day.minutes)],
                    today && "ring-1 ring-fg ring-offset-2 ring-offset-page",
                  )}
                />
                <Tooltip.Portal>
                  <Tooltip.Positioner side="top" sideOffset={8} className="z-50">
                    {/* One quiet line: the day, then its reading time (a dash when none). */}
                    <Tooltip.Popup className="flex items-center gap-2 rounded border border-border bg-surface-solid px-2.5 py-1.5 text-xs whitespace-nowrap shadow-popover transition-[opacity,scale] duration-100 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
                      <span className="text-fg">{label}</span>
                      <span className="text-fg-muted tabular-nums">{value}</span>
                    </Tooltip.Popup>
                  </Tooltip.Positioner>
                </Tooltip.Portal>
              </Tooltip.Root>
            );
          })}
        </ol>
      </Tooltip.Provider>
      <div className="mt-3 flex justify-between text-xs text-fg-muted">
        {wide ? (
          <>
            {/* Phones show the grid, so they get the grid's legend. */}
            <span className="sm:hidden">Less</span>
            <span className="max-sm:hidden">{days[0] ? shortDate(days[0].date) : null}</span>
            <span>avg {Math.round(averageMinutes)} min / reading day</span>
            <span className="sm:hidden">More</span>
            <span className="max-sm:hidden">Today</span>
          </>
        ) : (
          <>
            <span>Less</span>
            <span>avg {Math.round(averageMinutes)} min / reading day</span>
            <span>More</span>
          </>
        )}
      </div>
    </div>
  );
}

function parseDay(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
}

function longDate(date: string) {
  return parseDay(date).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function shortDate(date: string) {
  return parseDay(date).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

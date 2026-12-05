import { sql } from "drizzle-orm";
import { db } from "#db/client";

/**
 * Browsers report ICU zone names, which can be legacy aliases (Chrome in
 * India sends "Asia/Calcutta"). Postgres builds without the IANA "backward"
 * links reject those. An alias behaves exactly like its target, so a zone
 * Postgres lacks is mapped to one Postgres knows with the same UTC offsets
 * (sampled twice a year since 1970, so an alias resolves to its true twin); that is all day bucketing needs.
 */
type Zones = { names: Set<string>; byOffsets: Map<string, string[]> };

let zones: Promise<Zones> | null = null;

function loadPostgresZones() {
  zones ??= db
    .execute<{ name: string }>(sql`select name from pg_timezone_names`)
    .then((rows) => {
      const names = new Set<string>();
      const byOffsets = new Map<string, string[]>();
      for (const { name } of rows) {
        names.add(name);
        const key = offsetFingerprint(name);
        if (key) byOffsets.set(key, [...(byOffsets.get(key) ?? []), name]);
      }
      return { names, byOffsets };
    })
    .catch((error: unknown) => {
      zones = null; // retry on the next request
      throw error;
    });
  return zones;
}

const SAMPLES = (() => {
  const year = new Date().getUTCFullYear();
  const dates: Date[] = [];
  for (let y = 1970; y <= year + 1; y++) {
    dates.push(new Date(Date.UTC(y, 0, 15)), new Date(Date.UTC(y, 6, 15)));
  }
  return dates;
})();

function offsetFingerprint(tz: string): string | null {
  try {
    const format = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" });
    return SAMPLES.map(
      (d) => format.formatToParts(d).find((p) => p.type === "timeZoneName")?.value ?? "",
    ).join("|");
  } catch {
    return null;
  }
}

/** The zone as Postgres names it, or null when Postgres has no equivalent. */
export async function postgresTimeZone(tz: string): Promise<string | null> {
  const { names, byOffsets } = await loadPostgresZones();
  if (names.has(tz)) return tz;
  const key = offsetFingerprint(tz);
  const matches = key ? byOffsets.get(key) : undefined;
  if (!matches?.length) return null;
  // Prefer a zone in the same region ("Asia/Calcutta" → "Asia/Kolkata").
  const region = tz.split("/")[0];
  return matches.find((name) => name.startsWith(`${region}/`)) ?? matches[0]!;
}

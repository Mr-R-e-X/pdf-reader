import type { LibraryItem } from "./api";

export type LibraryFilter = "all" | "reading" | "finished" | "unread";
export type LibrarySort = "recent" | "title" | "added";

/** Title for display: server title, else the filename tidied up. */
export function documentTitle(item: Pick<LibraryItem, "filename" | "title">) {
  if (item.title) return item.title;
  return item.filename
    .replace(/\.pdf$/i, "")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isFinished(item: LibraryItem) {
  return item.finished ?? item.progress >= 0.99;
}

export function readingState(item: LibraryItem): "unread" | "reading" | "finished" {
  if (item.status !== "completed") return "unread";
  if (isFinished(item)) return "finished";
  return item.progress > 0 ? "reading" : "unread";
}

export function matchesFilter(item: LibraryItem, filter: LibraryFilter) {
  if (filter === "all") return true;
  return item.status === "completed" && readingState(item) === filter;
}

function recentTime(item: LibraryItem) {
  return Date.parse(item.lastReadAt ?? item.createdAt) || 0;
}

export function sortItems(items: LibraryItem[], sort: LibrarySort) {
  const sorted = [...items];
  if (sort === "title") {
    sorted.sort((a, b) => documentTitle(a).localeCompare(documentTitle(b)));
  } else if (sort === "added") {
    sorted.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  } else {
    sorted.sort((a, b) => recentTime(b) - recentTime(a));
  }
  return sorted;
}

/** Documents in progress, most recently read first (the "nightstand"). */
export function inProgress(items: LibraryItem[]) {
  return sortItems(
    items.filter((item) => item.status === "completed" && readingState(item) === "reading"),
    "recent",
  );
}

/** "18 min left", "3 h 10 min left" — or null when unknown. */
export function timeLeftLabel(minutes: number | null | undefined) {
  if (minutes == null) return null;
  if (minutes < 1) return "under a minute left";
  return `${formatMinutes(minutes)} left`;
}

/** 272 → "4 h 32 min". */
export function formatMinutes(minutes: number) {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

import type { Highlight } from "./api";

const TAG = /(^|\s)#([\p{L}\p{N}_-]+)/gu;

/** "#core #systems" in a note → ["core", "systems"]. */
export function parseTags(note: string | null | undefined): string[] {
  if (!note) return [];
  const tags = new Set<string>();
  for (const match of note.matchAll(TAG)) tags.add(match[2]!.toLowerCase());
  return [...tags];
}

/** The note without its #tags (they're shown as chips). */
export function stripTags(note: string) {
  return note
    .replace(TAG, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export type NoteGroup<H> = { key: string; title: string; items: H[] };

/** Group items by a key, keeping first-seen order. */
export function groupBy<H>(items: H[], keyOf: (item: H) => { key: string; title: string }) {
  const groups = new Map<string, NoteGroup<H>>();
  for (const item of items) {
    const { key, title } = keyOf(item);
    const group = groups.get(key) ?? { key, title, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}

type ExportItem = Pick<Highlight, "quote" | "note" | "createdAt">;

/**
 * Markdown export: one `##` per group, quotes as blockquotes, notes below.
 * Groups come in pre-sorted.
 */
export function toMarkdown(title: string, groups: Array<NoteGroup<ExportItem>>) {
  const lines = [`# ${title}`, ""];
  for (const group of groups) {
    lines.push(`## ${group.title}`, "");
    for (const item of group.items) {
      lines.push(
        ...item.quote
          .trim()
          .split("\n")
          .map((l) => `> ${l}`),
      );
      if (item.note) lines.push("", item.note.trim());
      lines.push("");
    }
  }
  return lines.join("\n").trimEnd() + "\n";
}

/** Save text as a file in the browser. */
export function downloadText(filename: string, text: string, type = "text/markdown") {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "MapReduce: Simplified…" → "mapreduce-simplified-notes.md". */
export function notesFilename(title: string) {
  const slug = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `${slug || "notes"}-notes.md`;
}

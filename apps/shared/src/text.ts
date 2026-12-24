/** Words in a text, split on whitespace (empty text, such as a figure, counts 0). */
export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

/** A readable title from an upload's filename: `deep_work-notes.pdf` → `deep work notes`. */
export function documentTitle(filename: string): string {
  const title = filename
    .replace(/\.pdf$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return title || filename;
}

/**
 * Only real PDFs: a ".pdf" name, a PDF content type when one was sent, and
 * the "%PDF-" signature (allowed anywhere in the first 1 KB, as readers
 * accept junk before it).
 */
export function isPdfUpload(name: string, type: string, bytes: Uint8Array): boolean {
  if (!/\.pdf$/i.test(name)) return false;
  if (type && type !== "application/pdf") return false;
  // "%PDF-" in the first KB (a plain byte scan: React Native has no latin1 TextDecoder).
  const head = bytes.subarray(0, 1024);
  const magic = [0x25, 0x50, 0x44, 0x46, 0x2d];
  for (let i = 0; i + magic.length <= head.length; i++) {
    if (magic.every((b, j) => head[i + j] === b)) return true;
  }
  return false;
}

export type SearchResult = {
  seq: number;
  offset: number;
  page: number;
  before: string;
  match: string;
  after: string;
};

/**
 * Case-insensitive matches of `q` in blocks (in seq order), with a little
 * context on each side; stops after `limit` results.
 */
export function searchBlocks(
  blocks: Iterable<{ seq: number; text: string; pageStart: number }>,
  q: string,
  limit: number,
): { results: SearchResult[]; truncated: boolean } {
  const needle = q.toLowerCase();
  const results: SearchResult[] = [];
  if (!needle) return { results, truncated: false };
  for (const row of blocks) {
    const haystack = row.text.toLowerCase();
    for (
      let at = haystack.indexOf(needle);
      at !== -1;
      at = haystack.indexOf(needle, at + needle.length)
    ) {
      results.push({
        seq: row.seq,
        offset: at,
        page: row.pageStart,
        before: row.text.slice(Math.max(0, at - 48), at),
        match: row.text.slice(at, at + needle.length),
        after: row.text.slice(at + needle.length, at + needle.length + 64),
      });
      if (results.length >= limit) break;
    }
    if (results.length >= limit) break;
  }
  return { results, truncated: results.length >= limit };
}

import { Search } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import type { ReadingBlock, TextPosition } from "@/lib/api";
import { sectionAt, type DocumentIndex } from "./outline";

const MAX_RESULTS = 200;

type SearchPanelProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  blocks: ReadingBlock[];
  index: DocumentIndex;
  onResult: (position: TextPosition, length: number) => void;
};

/** Find in this document; results show their section and page. */
export default function SearchPanel({
  open,
  onOpenChange,
  blocks,
  index,
  onResult,
}: SearchPanelProps) {
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query.trim());

  const results = useMemo(() => {
    if (deferred.length < 2) return [];
    const needle = deferred.toLowerCase();
    const found: Array<{
      seq: number;
      offset: number;
      before: string;
      match: string;
      after: string;
    }> = [];
    for (const block of blocks) {
      if (block.kind === "figure") continue;
      const haystack = block.text.toLowerCase();
      let at = haystack.indexOf(needle);
      while (at !== -1 && found.length < MAX_RESULTS) {
        found.push({
          seq: block.seq,
          offset: at,
          before: block.text.slice(Math.max(0, at - 48), at),
          match: block.text.slice(at, at + needle.length),
          after: block.text.slice(at + needle.length, at + needle.length + 64),
        });
        at = haystack.indexOf(needle, at + needle.length);
      }
      if (found.length >= MAX_RESULTS) break;
    }
    return found;
  }, [blocks, deferred]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange} side="right" title="Search">
      <div className="px-5 pb-6">
        <label className="mb-4 flex items-center gap-2.5 border-b border-border py-2 text-fg-muted focus-within:border-fg-muted [&_svg]:size-5">
          <Search aria-hidden="true" />
          <input
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find in this document"
            aria-label="Find in this document"
            className="w-full bg-transparent text-base text-fg outline-none placeholder:text-fg-muted"
          />
        </label>
        {deferred.length >= 2 ? (
          <p className="label mb-2" aria-live="polite">
            {results.length === MAX_RESULTS ? `${MAX_RESULTS}+` : results.length} result
            {results.length === 1 ? "" : "s"}
          </p>
        ) : null}
        <ol className="flex flex-col">
          {results.map((r) => {
            const section = sectionAt(index, r.seq);
            return (
              <li key={`${r.seq}:${r.offset}`}>
                <button
                  type="button"
                  onClick={() => onResult({ seq: r.seq, offset: r.offset }, r.match.length)}
                  className="w-full rounded-control px-2 py-2.5 text-left hover:bg-soft"
                >
                  <span className="block text-xs text-fg-muted">
                    {section ? `${section.text} · ` : ""}p. {blocks[r.seq]?.pageStart}
                  </span>
                  <span className="line-clamp-2 font-serif text-sm text-fg-secondary">
                    {r.before.length >= 48 ? "…" : ""}
                    {r.before}
                    <mark className="rounded-sm bg-hl-yellow text-fg">{r.match}</mark>
                    {r.after}…
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </Sheet>
  );
}

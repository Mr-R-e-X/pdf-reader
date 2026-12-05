import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { Sheet } from "@/components/ui/sheet";
import { searchDocument, type TextPosition } from "@/lib/api";
import { sectionAt, type DocumentIndex } from "./outline";

type SearchPanelProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  documentId: string;
  index: DocumentIndex;
  onResult: (position: TextPosition, length: number) => void;
};

/**
 * Find in this document. Searches on the server, since the reader only holds
 * a few pages of text at a time. Results show their section and page.
 */
export default function SearchPanel({
  open,
  onOpenChange,
  documentId,
  index,
  onResult,
}: SearchPanelProps) {
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");

  useEffect(
    function searchAfterTypingPause() {
      const timer = window.setTimeout(() => setTerm(query.trim()), 250);
      return () => window.clearTimeout(timer);
    },
    [query],
  );

  const search = useQuery({
    queryKey: ["document-search", documentId, term],
    queryFn: ({ signal }) => searchDocument(documentId, term, signal),
    enabled: open && term.length >= 2,
    staleTime: Infinity,
  });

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

        {term.length >= 2 && search.isFetching ? (
          <p className="flex items-center gap-2 text-sm text-fg-muted">
            <Spinner className="size-4" label="Searching" /> Searching…
          </p>
        ) : null}
        {search.isError ? (
          <p role="alert" className="text-sm text-danger">
            {search.error.message}
          </p>
        ) : null}
        {term.length >= 2 && search.isSuccess && !search.isFetching ? (
          <p className="label mb-2" aria-live="polite">
            {search.data.truncated ? `${search.data.results.length}+` : search.data.results.length}{" "}
            result{search.data.results.length === 1 ? "" : "s"}
          </p>
        ) : null}

        <ol className="flex flex-col">
          {(term.length >= 2 ? (search.data?.results ?? []) : []).map((r) => {
            const section = sectionAt(index, r.seq);
            return (
              <li key={`${r.seq}:${r.offset}`}>
                <button
                  type="button"
                  onClick={() => onResult({ seq: r.seq, offset: r.offset }, r.match.length)}
                  className="w-full rounded-control px-2 py-2.5 text-left hover:bg-soft"
                >
                  <span className="block text-xs text-fg-muted">
                    {section ? `${section.text} · ` : ""}p. {r.page}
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

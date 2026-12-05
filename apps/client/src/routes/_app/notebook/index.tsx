import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Download } from "lucide-react";
import { PageContent, PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { ErrorMessage } from "@/components/ui/error-message";
import { Skeleton } from "@/components/ui/skeleton";
import { HIGHLIGHT_COLORS, type HighlightColor, type NotebookHighlight } from "@/lib/api";
import { downloadText, groupBy, parseTags, toMarkdown } from "@/lib/notes";
import { allHighlightsQuery } from "@/queries/highlights";
import NotebookFilters from "./-components/notebook-filters";
import NotebookList from "./-components/notebook-list";

export type NotebookSearch = {
  q?: string;
  doc?: string;
  color?: HighlightColor;
  tag?: string;
  notesOnly?: boolean;
};

export const Route = createFileRoute("/_app/notebook/")({
  validateSearch: (search: Record<string, unknown>): NotebookSearch => ({
    ...(typeof search.q === "string" && search.q ? { q: search.q } : {}),
    ...(typeof search.doc === "string" && search.doc ? { doc: search.doc } : {}),
    ...(HIGHLIGHT_COLORS.includes(search.color as HighlightColor)
      ? { color: search.color as HighlightColor }
      : {}),
    ...(typeof search.tag === "string" && search.tag ? { tag: search.tag } : {}),
    ...(search.notesOnly === true || search.notesOnly === "true" ? { notesOnly: true } : {}),
  }),
  head: () => ({ meta: [{ title: "Notebook · Margin" }] }),
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(allHighlightsQuery()).catch(() => undefined),
  component: Notebook,
});

function Notebook() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const highlights = useQuery(allHighlightsQuery());

  function update(patch: Partial<NotebookSearch>) {
    void navigate({
      search: (prev) => {
        const next: NotebookSearch = { ...prev, ...patch };
        for (const key of Object.keys(next) as Array<keyof NotebookSearch>) {
          if (next[key] === undefined || next[key] === "" || next[key] === false) delete next[key];
        }
        return next;
      },
      replace: true,
    });
  }

  if (highlights.status === "pending") {
    return (
      <PageContent>
        <PageHeader title="Notebook" />
        <div className="flex flex-col gap-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      </PageContent>
    );
  }
  if (highlights.status === "error") {
    return (
      <PageContent>
        <PageHeader title="Notebook" />
        <ErrorMessage
          message={highlights.error.message}
          onRetry={() => void highlights.refetch()}
        />
      </PageContent>
    );
  }

  const all = highlights.data.highlights;
  const filtered = filterHighlights(all, search);
  const documents = groupBy(all, (h) => ({ key: h.document.id, title: h.document.title })).map(
    (g) => ({ id: g.key, title: g.title, count: g.items.length }),
  );
  const tags = [...new Set(all.flatMap((h) => parseTags(h.note)))].sort();

  function exportMarkdown() {
    const groups = groupBy(filtered, (h) => ({
      key: `${h.document.id}:${h.section?.seq ?? -1}`,
      title: `${h.document.title}${h.section ? ` — ${h.section.text}` : ""}`,
    }));
    downloadText("margin-notebook.md", toMarkdown("Notebook", groups));
  }

  return (
    <PageContent>
      <PageHeader
        title="Notebook"
        actions={
          filtered.length > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              icon={<Download aria-hidden="true" />}
              onClick={exportMarkdown}
            >
              Export Markdown
            </Button>
          ) : null
        }
      />
      {all.length === 0 ? (
        <p className="max-w-md text-fg-secondary">
          Highlights and notes you make while reading gather here, across every document. Select
          text in the reader to start.
        </p>
      ) : (
        <>
          <NotebookFilters
            search={search}
            documents={documents}
            tags={tags}
            total={all.length}
            shown={filtered.length}
            onChange={update}
          />
          <NotebookList highlights={filtered} onTag={(tag) => update({ tag })} />
        </>
      )}
    </PageContent>
  );
}

function filterHighlights(all: NotebookHighlight[], search: NotebookSearch) {
  const q = search.q?.trim().toLowerCase();
  return all.filter(
    (h) =>
      (!search.doc || h.document.id === search.doc) &&
      (!search.color || h.color === search.color) &&
      (!search.tag || parseTags(h.note).includes(search.tag)) &&
      (!search.notesOnly || Boolean(h.note)) &&
      (!q ||
        h.quote.toLowerCase().includes(q) ||
        (h.note ?? "").toLowerCase().includes(q) ||
        h.document.title.toLowerCase().includes(q)),
  );
}

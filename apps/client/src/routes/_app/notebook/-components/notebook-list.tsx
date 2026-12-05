import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import BookCover from "@/components/book-cover";
import { Button } from "@/components/ui/button";
import { updateHighlight, type NotebookHighlight } from "@/lib/api";
import { cn } from "@/lib/utils";
import { relativeTime } from "@/lib/format";
import { groupBy, parseTags, stripTags } from "@/lib/notes";

const MARK: Record<NotebookHighlight["color"], string> = {
  yellow: "bg-hl-yellow",
  green: "bg-hl-green",
  blue: "bg-hl-blue",
  pink: "bg-hl-pink",
};

type NotebookListProps = {
  highlights: NotebookHighlight[];
  onTag: (tag: string) => void;
};

/** Highlights grouped by document, then by section. */
export default function NotebookList({ highlights, onTag }: NotebookListProps) {
  if (highlights.length === 0) {
    return <p className="text-fg-muted">Nothing matches these filters.</p>;
  }
  const documents = groupBy(highlights, (h) => ({ key: h.document.id, title: h.document.title }));

  return (
    <div className="flex flex-col gap-14">
      {documents.map((doc) => {
        const sorted = [...doc.items].sort(
          (a, b) => a.startSeq - b.startSeq || a.startOffset - b.startOffset,
        );
        const sections = groupBy(sorted, (h) => ({
          key: String(h.section?.seq ?? -1),
          title: h.section?.text ?? "Front matter",
        }));
        return (
          <section
            key={doc.key}
            aria-labelledby={`doc-${doc.key}`}
            className="grid gap-6 sm:grid-cols-[96px_1fr] sm:gap-10"
          >
            <Link
              to="/read/$documentId"
              params={{ documentId: doc.key }}
              className="max-sm:hidden"
              tabIndex={-1}
            >
              <BookCover id={doc.key} title={doc.title} size="sm" />
            </Link>
            <div className="min-w-0">
              <h2 id={`doc-${doc.key}`} className="font-serif text-2xl leading-tight">
                {doc.title}
              </h2>
              <p className="mt-1 mb-6 text-sm text-fg-muted">
                {doc.items.length} highlight{doc.items.length === 1 ? "" : "s"}
              </p>
              {sections.map((section) => (
                <div key={section.key} className="mb-8 last:mb-0">
                  <p className="label mb-3">{section.title}</p>
                  <ul className="flex flex-col gap-6">
                    {section.items.map((h) => (
                      <NotebookItem key={h.id} highlight={h} onTag={onTag} />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

type NotebookItemProps = {
  highlight: NotebookHighlight;
  onTag: (tag: string) => void;
};

function NotebookItem({ highlight: h, onTag }: NotebookItemProps) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(h.note ?? "");
  const save = useMutation({
    mutationFn: (note: string | null) => updateHighlight(h.document.id, h.id, { note }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.refetchQueries({ queryKey: ["highlights"] }),
        queryClient.refetchQueries({ queryKey: ["annotations", h.document.id] }),
      ]);
      setEditing(false);
    },
  });
  const tags = parseTags(h.note);

  return (
    <li className="group max-w-3xl">
      <blockquote className="font-serif text-lg leading-relaxed font-light italic">
        <span className={cn("box-decoration-clone rounded-sm px-0.5", MARK[h.color])}>
          {h.quote}
        </span>
      </blockquote>

      {editing ? (
        <form
          className="mt-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(draft.trim() || null);
          }}
        >
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setEditing(false);
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save.mutate(draft.trim() || null);
            }}
            rows={3}
            maxLength={5000}
            placeholder="Add a note… use #tags to group ideas"
            className="w-full rounded-control border border-border bg-surface-solid px-3 py-2 text-sm outline-none focus:border-fg-muted"
          />
          <div className="mt-2 flex items-center gap-2">
            <Button size="sm" variant="primary" type="submit" disabled={save.isPending}>
              {save.isPending ? "Saving…" : "Save note"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            {save.isError ? (
              <span role="alert" className="text-xs text-danger">
                {save.error.message}
              </span>
            ) : null}
          </div>
        </form>
      ) : h.note ? (
        <p className="mt-2.5 text-sm whitespace-pre-wrap text-fg-secondary">{stripTags(h.note)}</p>
      ) : null}

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
        {tags.map((tag) => (
          <button
            key={tag}
            type="button"
            onClick={() => onTag(tag)}
            className="text-accent hover:underline"
          >
            #{tag}
          </button>
        ))}
        <span>{relativeTime(h.createdAt)}</span>
        {!editing ? (
          <button type="button" onClick={() => setEditing(true)} className="hover:text-fg">
            {h.note ? "Edit note" : "Add note"}
          </button>
        ) : null}
        <Link
          to="/read/$documentId"
          params={{ documentId: h.document.id }}
          search={{ at: `${h.startSeq}:${h.startOffset}` }}
          className="flex items-center gap-0.5 hover:text-fg [&_svg]:size-3.5"
        >
          Open in book <ArrowUpRight aria-hidden="true" />
        </Link>
      </div>
    </li>
  );
}

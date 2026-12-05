import { Bookmark as BookmarkIcon, Check, Copy, Download, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import type { Annotations, Highlight, ReadingBlock, TextPosition } from "@/lib/api";
import { cn } from "@/lib/utils";
import { relativeTime } from "@/lib/format";
import {
  downloadText,
  groupBy,
  notesFilename,
  parseTags,
  stripTags,
  toMarkdown,
} from "@/lib/notes";
import { sectionAt, type DocumentIndex } from "./outline";

type Tab = "all" | "highlights" | "notes";

type NotebookDrawerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  blocks: ReadingBlock[];
  index: DocumentIndex;
  annotations: Annotations;
  busy: boolean;
  onJump: (position: TextPosition) => void;
  onSaveNote: (id: string, note: string | null) => Promise<unknown>;
  onDeleteHighlight: (id: string) => void;
  onDeleteBookmark: (id: string) => void;
};

type Item =
  | { kind: "highlight"; seq: number; offset: number; h: Highlight }
  | { kind: "bookmark"; seq: number; offset: number; id: string; label: string };

/** This document's notebook: highlights, notes and bookmarks grouped by section. */
export default function NotebookDrawer({
  open,
  onOpenChange,
  title,
  blocks,
  index,
  annotations,
  busy,
  onJump,
  onSaveNote,
  onDeleteHighlight,
  onDeleteBookmark,
}: NotebookDrawerProps) {
  const [tab, setTab] = useState<Tab>("all");
  const [tag, setTag] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const highlights = annotations.highlights;
  const notes = highlights.filter((h) => h.note);
  const tags = useMemo(
    () => [...new Set(highlights.flatMap((h) => parseTags(h.note)))].sort(),
    [highlights],
  );

  const items: Item[] = [
    ...highlights
      .filter((h) => tab !== "notes" || h.note)
      .filter((h) => !tag || parseTags(h.note).includes(tag))
      .map((h): Item => ({ kind: "highlight", seq: h.startSeq, offset: h.startOffset, h })),
    ...(tab === "all" && !tag
      ? annotations.bookmarks.map((b): Item => ({
          kind: "bookmark",
          seq: b.seq,
          offset: 0,
          id: b.id,
          label: b.label ?? blocks[b.seq]?.text.slice(0, 80) ?? "Bookmark",
        }))
      : []),
  ].sort((a, b) => a.seq - b.seq || a.offset - b.offset);

  const groupKey = (seq: number) => {
    const section = sectionAt(index, seq);
    return section
      ? { key: String(section.seq), title: section.text }
      : { key: "front", title: "Front matter" };
  };
  const groups = groupBy(items, (item) => groupKey(item.seq));

  function markdown() {
    const sorted = [...highlights].sort(
      (a, b) => a.startSeq - b.startSeq || a.startOffset - b.startOffset,
    );
    return toMarkdown(
      title,
      groupBy(sorted, (h) => groupKey(h.startSeq)),
    );
  }

  function copyAll() {
    void navigator.clipboard.writeText(markdown()).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  }

  const counts: Record<Tab, number> = {
    all: highlights.length + annotations.bookmarks.length,
    highlights: highlights.length,
    notes: notes.length,
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange} side="right" title="Notebook" modal={false}>
      <div className="flex min-h-full flex-col">
        <div className="sticky top-0 z-10 bg-surface-solid px-5 pb-3">
          <div
            role="tablist"
            aria-label="Show"
            className="flex gap-5 border-b border-border text-sm"
          >
            {(["all", "highlights", "notes"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={cn(
                  "-mb-px border-b-2 pb-2 capitalize transition-colors",
                  tab === t
                    ? "border-fg font-medium text-fg"
                    : "border-transparent text-fg-muted hover:text-fg",
                )}
              >
                {t} <span className="text-fg-muted tabular-nums">{counts[t]}</span>
              </button>
            ))}
          </div>
          {tags.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {tags.map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={tag === t}
                  onClick={() => setTag((cur) => (cur === t ? null : t))}
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-xs transition-colors",
                    tag === t
                      ? "bg-inverse text-fg-inverse"
                      : "bg-soft text-fg-secondary hover:text-fg",
                  )}
                >
                  #{t}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="flex-1 px-5 pb-6">
          {groups.length === 0 ? (
            <p className="mt-4 text-sm text-fg-muted">
              {highlights.length === 0
                ? "Select text while reading to highlight it or add a note."
                : "Nothing here with this filter."}
            </p>
          ) : null}
          {groups.map((group) => (
            <section key={group.key} className="mt-5">
              <p className="label mb-2 truncate normal-case tracking-normal">
                {group.title}
                <span className="ml-1 text-fg-muted">
                  · p. {blocks[group.items[0]!.seq]?.pageStart}
                </span>
              </p>
              <ul className="flex flex-col gap-3">
                {group.items.map((item) =>
                  item.kind === "bookmark" ? (
                    <li key={`b-${item.id}`} className="group flex items-center gap-2 text-sm">
                      <button
                        type="button"
                        onClick={() => onJump({ seq: item.seq, offset: 0 })}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left text-fg-secondary hover:text-fg"
                      >
                        <BookmarkIcon
                          aria-hidden="true"
                          className="size-3.5 shrink-0 fill-accent text-accent"
                        />
                        <span className="truncate">{item.label}</span>
                      </button>
                      <DeleteButton
                        label="Remove bookmark"
                        onClick={() => onDeleteBookmark(item.id)}
                      />
                    </li>
                  ) : (
                    <NotebookEntry
                      key={item.h.id}
                      highlight={item.h}
                      busy={busy}
                      onJump={() => onJump({ seq: item.h.startSeq, offset: item.h.startOffset })}
                      onSaveNote={(note) => onSaveNote(item.h.id, note)}
                      onDelete={() => onDeleteHighlight(item.h.id)}
                      onTag={setTag}
                    />
                  ),
                )}
              </ul>
            </section>
          ))}
        </div>

        {highlights.length > 0 ? (
          <div className="sticky bottom-0 flex gap-2 border-t border-border bg-surface-solid px-5 py-3">
            <Button
              size="sm"
              icon={<Download aria-hidden="true" />}
              onClick={() => downloadText(notesFilename(title), markdown())}
            >
              Export Markdown
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              onClick={copyAll}
            >
              {copied ? "Copied" : "Copy all"}
            </Button>
          </div>
        ) : null}
      </div>
    </Sheet>
  );
}

const SWATCH: Record<Highlight["color"], string> = {
  yellow: "bg-hl-yellow",
  green: "bg-hl-green",
  blue: "bg-hl-blue",
  pink: "bg-hl-pink",
};

type NotebookEntryProps = {
  highlight: Highlight;
  busy: boolean;
  onJump: () => void;
  onSaveNote: (note: string | null) => Promise<unknown>;
  onDelete: () => void;
  onTag: (tag: string) => void;
};

function NotebookEntry({
  highlight,
  busy,
  onJump,
  onSaveNote,
  onDelete,
  onTag,
}: NotebookEntryProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(highlight.note ?? "");
  const tags = parseTags(highlight.note);

  async function save() {
    await onSaveNote(draft.trim() || null);
    setEditing(false);
  }

  return (
    <li className="group rounded-control">
      <button type="button" onClick={onJump} className="block w-full text-left">
        <span
          className={cn(
            "box-decoration-clone rounded-sm px-0.5 font-serif text-sm leading-relaxed text-fg",
            SWATCH[highlight.color],
          )}
        >
          {highlight.quote}
        </span>
      </button>

      {editing ? (
        <form
          className="mt-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void save();
              if (e.key === "Escape") setEditing(false);
            }}
            rows={3}
            maxLength={5000}
            placeholder="Add a note… use #tags to group ideas"
            className="w-full rounded-control border border-border bg-page px-3 py-2 text-sm outline-none focus:border-fg-muted"
          />
          <div className="mt-1.5 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" type="submit" disabled={busy}>
              Save
            </Button>
          </div>
        </form>
      ) : highlight.note ? (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="mt-1.5 block w-full text-left text-sm text-fg-secondary hover:text-fg"
          title="Edit note"
        >
          {stripTags(highlight.note)}
        </button>
      ) : null}

      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted">
        {tags.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => onTag(t)}
            className="text-accent hover:underline"
          >
            #{t}
          </button>
        ))}
        <span>{relativeTime(highlight.updatedAt)}</span>
        {!editing && !highlight.note ? (
          <button type="button" onClick={() => setEditing(true)} className="hover:text-fg">
            Add note
          </button>
        ) : null}
        <span className="ml-auto">
          <DeleteButton label="Delete highlight" onClick={onDelete} />
        </span>
      </div>
    </li>
  );
}

function DeleteButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid size-7 place-items-center rounded-full text-fg-muted opacity-0 group-hover:opacity-100 hover:text-danger focus-visible:opacity-100 [&_svg]:size-3.5"
    >
      <Trash2 aria-hidden="true" />
    </button>
  );
}

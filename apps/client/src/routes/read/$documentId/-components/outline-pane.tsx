import { Bookmark as BookmarkIcon, Check, X } from "lucide-react";
import type { BlockMeta, Bookmark } from "@/lib/api";
import { cn } from "@/lib/utils";
import { sectionAt, type DocumentIndex } from "./outline";

type OutlinePaneProps = {
  title: string;
  index: DocumentIndex;
  blocks: BlockMeta[];
  bookmarks: Bookmark[];
  currentSeq: number;
  /** Furthest block reached; sections before it are marked read. */
  furthestSeq: number;
  /** 0–1 through the document. */
  progress: number;
  onJump: (seq: number) => void;
  onDeleteBookmark: (id: string) => void;
  onClose?: () => void;
};

/** Study-style outline: headings with pages, ✓ when read, bookmarks as ribbons. */
export default function OutlinePane({
  title,
  index,
  blocks,
  bookmarks,
  currentSeq,
  furthestSeq,
  progress,
  onJump,
  onDeleteBookmark,
  onClose,
}: OutlinePaneProps) {
  const current = sectionAt(index, currentSeq);
  const ribbonsBySection = new Map<number, Bookmark[]>();
  for (const b of bookmarks) {
    const key = sectionAt(index, b.seq)?.seq ?? -1;
    ribbonsBySection.set(key, [...(ribbonsBySection.get(key) ?? []), b]);
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start gap-2 px-5 pt-5 pb-4">
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 font-serif text-base leading-snug">{title}</p>
          <p className="mt-1 text-xs text-fg-muted tabular-nums">
            {Math.round(progress * 100)}% read
          </p>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close outline"
            className="grid size-8 place-items-center rounded-full text-fg-muted hover:bg-soft hover:text-fg [&_svg]:size-4"
          >
            <X aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <nav aria-label="Outline" className="min-h-0 flex-1 overflow-y-auto px-3 pb-6">
        {index.outline.length === 0 ? (
          <p className="px-2 text-sm text-fg-muted">No chapters were detected in this document.</p>
        ) : (
          <ol className="flex flex-col">
            {index.outline.map((entry) => {
              const read = entry.endSeq < furthestSeq;
              const isCurrent = current?.seq === entry.seq;
              const ribbons = ribbonsBySection.get(entry.seq) ?? [];
              return (
                <li key={entry.seq}>
                  <button
                    type="button"
                    onClick={() => onJump(entry.seq)}
                    aria-current={isCurrent ? "location" : undefined}
                    className={cn(
                      "flex w-full items-baseline gap-2 rounded-control py-1.5 pr-2 text-left text-sm transition-colors hover:bg-soft",
                      entry.level === 1 && "pl-2 font-medium",
                      entry.level === 2 && "pl-5",
                      entry.level === 3 && "pl-8 text-fg-secondary",
                      isCurrent && "bg-soft text-fg",
                    )}
                  >
                    <span className="min-w-0 flex-1">{entry.text}</span>
                    {ribbons.length > 0 ? (
                      <BookmarkIcon
                        aria-label="Bookmarked"
                        className="size-3.5 shrink-0 self-center fill-accent text-accent"
                      />
                    ) : null}
                    {read ? (
                      <Check
                        aria-label="Read"
                        className="size-3.5 shrink-0 self-center text-success"
                      />
                    ) : null}
                    <span className="w-6 shrink-0 text-right text-xs text-fg-muted tabular-nums">
                      {entry.pageStart}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}

        {bookmarks.length > 0 ? (
          <section className="mt-6 px-2">
            <p className="label mb-2">Bookmarks</p>
            <ul className="flex flex-col">
              {[...bookmarks]
                .sort((a, b) => a.seq - b.seq)
                .map((b) => {
                  const block = blocks[b.seq];
                  return (
                    <li key={b.id} className="group flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onJump(b.seq)}
                        className="flex min-w-0 flex-1 items-baseline gap-2 rounded-control py-1.5 text-left text-sm hover:text-fg"
                      >
                        <BookmarkIcon
                          aria-hidden="true"
                          className="size-3.5 shrink-0 self-center fill-accent text-accent"
                        />
                        <span className="truncate text-fg-secondary">
                          {b.label ?? (block ? `Page ${block.pageStart}` : "Bookmark")}
                        </span>
                        <span className="ml-auto text-xs text-fg-muted tabular-nums">
                          {block?.pageStart}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteBookmark(b.id)}
                        aria-label="Remove bookmark"
                        className="grid size-7 place-items-center rounded-full text-fg-muted opacity-0 group-hover:opacity-100 hover:text-danger focus-visible:opacity-100 [&_svg]:size-3.5"
                      >
                        <X aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
            </ul>
          </section>
        ) : null}
      </nav>
    </div>
  );
}

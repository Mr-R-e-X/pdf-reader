import { Bookmark as BookmarkIcon, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { Annotations, ReadingBlock, TextPosition } from "@/lib/api";

type Tab = "contents" | "bookmarks" | "highlights";

type AnnotationsPanelProps = {
  blocks: ReadingBlock[];
  annotations: Annotations;
  /** Block currently at the top of the screen, to mark the current chapter. */
  currentSeq: number;
  onJump: (position: TextPosition) => void;
  onDeleteBookmark: (id: string) => void;
  onDeleteHighlight: (id: string) => void;
  onClose: () => void;
};

/** Side panel: table of contents, bookmarks, highlights & notes. */
export default function AnnotationsPanel({
  blocks,
  annotations,
  currentSeq,
  onJump,
  onDeleteBookmark,
  onDeleteHighlight,
  onClose,
}: AnnotationsPanelProps) {
  const headings = blocks.filter((b) => b.kind === "heading");
  const [tab, setTab] = useState<Tab>(headings.length > 0 ? "contents" : "highlights");
  const currentHeading = [...headings].reverse().find((h) => h.seq <= currentSeq)?.seq;
  const bySeq = new Map(blocks.map((b) => [b.seq, b]));

  return (
    <aside className="reader-panel" aria-label="Contents and notes">
      <div className="panel-head">
        <div className="panel-tabs" role="tablist">
          <TabButton tab="contents" current={tab} onSelect={setTab} label="Contents" />
          <TabButton
            tab="bookmarks"
            current={tab}
            onSelect={setTab}
            label={`Bookmarks (${annotations.bookmarks.length})`}
          />
          <TabButton
            tab="highlights"
            current={tab}
            onSelect={setTab}
            label={`Notes (${annotations.highlights.length})`}
          />
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close panel">
          <X aria-hidden="true" className="icon" />
        </button>
      </div>

      <div className="panel-body">
        {tab === "contents" ? (
          headings.length === 0 ? (
            <p className="panel-empty">No chapters were detected in this document.</p>
          ) : (
            <ol className="toc">
              {headings.map((h) => (
                <li key={h.seq}>
                  <button
                    type="button"
                    className={`toc-item level-${h.level ?? 3}${h.seq === currentHeading ? " is-current" : ""}`}
                    onClick={() => onJump({ seq: h.seq, offset: 0 })}
                  >
                    <span>{h.text}</span>
                    <span className="panel-meta">p. {h.pageStart}</span>
                  </button>
                </li>
              ))}
            </ol>
          )
        ) : null}

        {tab === "bookmarks" ? (
          annotations.bookmarks.length === 0 ? (
            <p className="panel-empty">
              No bookmarks yet. Use the{" "}
              <BookmarkIcon aria-hidden="true" className="icon inline-icon" /> button to mark a
              page.
            </p>
          ) : (
            <ul className="annotation-list">
              {annotations.bookmarks.map((b) => {
                const block = bySeq.get(b.seq);
                return (
                  <li key={b.id} className="annotation-item">
                    <button
                      type="button"
                      className="annotation-jump"
                      onClick={() => onJump({ seq: b.seq, offset: 0 })}
                    >
                      <span className="annotation-text">
                        {b.label || snippet(block?.text ?? "")}
                      </span>
                      <span className="panel-meta">p. {block?.pageStart}</span>
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => onDeleteBookmark(b.id)}
                      aria-label="Remove bookmark"
                      title="Remove bookmark"
                    >
                      <Trash2 aria-hidden="true" className="icon" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        ) : null}

        {tab === "highlights" ? (
          annotations.highlights.length === 0 ? (
            <p className="panel-empty">
              No highlights yet. Select text to highlight it or add a note.
            </p>
          ) : (
            <ul className="annotation-list">
              {annotations.highlights.map((h) => (
                <li key={h.id} className="annotation-item">
                  <button
                    type="button"
                    className="annotation-jump"
                    onClick={() => onJump({ seq: h.startSeq, offset: h.startOffset })}
                  >
                    <span className={`annotation-quote quote-${h.color}`}>
                      {snippet(h.quote, 220)}
                    </span>
                    {h.note ? <span className="annotation-note">{h.note}</span> : null}
                    <span className="panel-meta">p. {bySeq.get(h.startSeq)?.pageStart}</span>
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => onDeleteHighlight(h.id)}
                    aria-label="Delete highlight"
                    title="Delete highlight"
                  >
                    <Trash2 aria-hidden="true" className="icon" />
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </div>
    </aside>
  );
}

type TabButtonProps = {
  tab: Tab;
  current: Tab;
  label: string;
  onSelect: (tab: Tab) => void;
};

function TabButton({ tab, current, label, onSelect }: TabButtonProps) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={tab === current}
      className={tab === current ? "is-active" : ""}
      onClick={() => onSelect(tab)}
    >
      {label}
    </button>
  );
}

function snippet(text: string, max = 120): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

import { Check, Copy, NotebookPen, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { HIGHLIGHT_COLORS, type Highlight, type HighlightColor } from "@/lib/api";

type SelectionMenuProps = {
  rect: DOMRect;
  text: string;
  busy: boolean;
  onHighlight: (color: HighlightColor) => void;
  onNote: () => void;
};

/** Floating menu over selected text: highlight colors, add note, copy. */
export default function SelectionMenu({
  rect,
  text,
  busy,
  onHighlight,
  onNote,
}: SelectionMenuProps) {
  const copy = useCopy();

  return (
    <div
      className="reader-floating selection-menu"
      style={floatingStyle(rect)}
      role="toolbar"
      aria-label="Selection"
      // Keep the text selected while using the menu.
      onPointerDown={(e) => e.preventDefault()}
    >
      <ColorSwatches disabled={busy} onPick={onHighlight} />
      <span className="menu-divider" />
      <button type="button" className="menu-button" disabled={busy} onClick={onNote}>
        <NotebookPen aria-hidden="true" className="icon" />
        Note
      </button>
      <button type="button" className="menu-button" onClick={() => copy.copy(text)}>
        {copy.copied ? (
          <Check aria-hidden="true" className="icon" />
        ) : (
          <Copy aria-hidden="true" className="icon" />
        )}
        {copy.copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

type HighlightPopoverProps = {
  rect: DOMRect;
  highlight: Highlight;
  /** Open with the note editor showing. */
  editNote: boolean;
  busy: boolean;
  onColor: (color: HighlightColor) => void;
  onSaveNote: (note: string) => void;
  onDelete: () => void;
  onClose: () => void;
};

/** Popover for an existing highlight: change color, edit note, copy, delete. */
export function HighlightPopover({
  rect,
  highlight,
  editNote,
  busy,
  onColor,
  onSaveNote,
  onDelete,
  onClose,
}: HighlightPopoverProps) {
  const [editing, setEditing] = useState(editNote);
  const [note, setNote] = useState(highlight.note ?? "");
  const copy = useCopy();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(
    function closeOnOutsideClickOrEscape() {
      const onPointer = (e: PointerEvent) => {
        if (!panelRef.current?.contains(e.target as Node)) onClose();
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") onClose();
      };
      // Defer so the click that opened the popover doesn't close it.
      const timer = window.setTimeout(() => document.addEventListener("pointerdown", onPointer), 0);
      document.addEventListener("keydown", onKey);
      return () => {
        clearTimeout(timer);
        document.removeEventListener("pointerdown", onPointer);
        document.removeEventListener("keydown", onKey);
      };
    },
    [onClose],
  );

  return (
    <div
      ref={panelRef}
      className="reader-floating highlight-popover"
      style={floatingStyle(rect)}
      role="dialog"
      aria-label="Highlight"
    >
      <div className="popover-row">
        <ColorSwatches disabled={busy} active={highlight.color} onPick={onColor} />
        <span className="menu-divider" />
        <button
          type="button"
          className="menu-button"
          aria-pressed={editing}
          onClick={() => setEditing((v) => !v)}
        >
          <NotebookPen aria-hidden="true" className="icon" />
          {highlight.note ? "Edit note" : "Note"}
        </button>
        <button type="button" className="menu-button" onClick={() => copy.copy(highlight.quote)}>
          {copy.copied ? (
            <Check aria-hidden="true" className="icon" />
          ) : (
            <Copy aria-hidden="true" className="icon" />
          )}
          {copy.copied ? "Copied" : "Copy"}
        </button>
        <button
          type="button"
          className="menu-button is-danger"
          disabled={busy}
          onClick={onDelete}
          aria-label="Delete highlight"
          title="Delete highlight"
        >
          <Trash2 aria-hidden="true" className="icon" />
        </button>
      </div>

      {editing ? (
        <form
          className="note-form"
          onSubmit={(e) => {
            e.preventDefault();
            onSaveNote(note);
          }}
        >
          <textarea
            // Opening the note editor is the user's intent: focus it.
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add a note…"
            rows={3}
            maxLength={5000}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onSaveNote(note);
            }}
          />
          <div className="note-actions">
            <button type="button" className="button ghost-button" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="button" disabled={busy}>
              Save note
            </button>
          </div>
        </form>
      ) : highlight.note ? (
        <p className="note-preview">{highlight.note}</p>
      ) : null}
    </div>
  );
}

type ColorSwatchesProps = {
  active?: HighlightColor;
  disabled: boolean;
  onPick: (color: HighlightColor) => void;
};

function ColorSwatches({ active, disabled, onPick }: ColorSwatchesProps) {
  return (
    <div className="swatches">
      {HIGHLIGHT_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          className={`swatch swatch-${color}${active === color ? " is-active" : ""}`}
          disabled={disabled}
          aria-label={`Highlight ${color}`}
          title={`Highlight ${color}`}
          onClick={() => onPick(color)}
        />
      ))}
    </div>
  );
}

function useCopy() {
  const [copied, setCopied] = useState(false);
  useEffect(
    function resetCopiedLabel() {
      if (!copied) return;
      const timer = window.setTimeout(() => setCopied(false), 1500);
      return () => clearTimeout(timer);
    },
    [copied],
  );
  return {
    copied,
    copy: (text: string) => {
      void navigator.clipboard
        .writeText(text)
        .then(() => setCopied(true))
        .catch(() => {
          // Clipboard API blocked: fall back to the browser's copy command on
          // the current selection.
          if (document.execCommand("copy")) setCopied(true);
        });
    },
  };
}

/** Position a floating panel above the rect (or below if there's no room). */
function floatingStyle(rect: DOMRect): React.CSSProperties {
  const above = rect.top > 140;
  const left = Math.min(Math.max(rect.left + rect.width / 2, 170), window.innerWidth - 170);
  return above
    ? { left, top: rect.top - 10, transform: "translate(-50%, -100%)" }
    : { left, top: rect.bottom + 10, transform: "translateX(-50%)" };
}

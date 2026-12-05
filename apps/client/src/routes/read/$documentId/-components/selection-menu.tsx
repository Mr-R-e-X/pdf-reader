import { BookA, Check, Copy, NotebookPen, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { HIGHLIGHT_COLORS, type Highlight, type HighlightColor } from "@/lib/api";
import { cn } from "@/lib/utils";

const FLOATING =
  "fixed z-40 rounded-card border border-border bg-surface-solid text-fg shadow-popover";

type SelectionMenuProps = {
  rect: DOMRect;
  text: string;
  busy: boolean;
  onHighlight: (color: HighlightColor) => void;
  onNote: () => void;
};

/** Floating menu over selected text: highlight colors, note, copy, define. */
export default function SelectionMenu({
  rect,
  text,
  busy,
  onHighlight,
  onNote,
}: SelectionMenuProps) {
  const copy = useCopy();
  const word = singleWord(text);

  return (
    <div
      className={cn(FLOATING, "flex items-center gap-1 p-1.5")}
      style={floatingStyle(rect)}
      role="toolbar"
      aria-label="Selection"
      // Keep the text selected while using the menu.
      onPointerDown={(e) => e.preventDefault()}
    >
      <ColorSwatches disabled={busy} onPick={onHighlight} />
      <Divider />
      <MenuButton disabled={busy} onClick={onNote}>
        <NotebookPen aria-hidden="true" />
        Note
      </MenuButton>
      <MenuButton onClick={() => copy.copy(text)}>
        {copy.copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {copy.copied ? "Copied" : "Copy"}
      </MenuButton>
      {word ? (
        <MenuButton
          onClick={() =>
            window.open(
              `https://duckduckgo.com/?q=${encodeURIComponent(`define ${word}`)}`,
              "_blank",
              "noopener,noreferrer",
            )
          }
        >
          <BookA aria-hidden="true" />
          Define
        </MenuButton>
      ) : null}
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
      className={cn(FLOATING, "w-[min(360px,calc(100vw-24px))] p-1.5")}
      style={floatingStyle(rect)}
      role="dialog"
      aria-label="Highlight"
    >
      <div className="flex items-center gap-1">
        <ColorSwatches disabled={busy} active={highlight.color} onPick={onColor} />
        <Divider />
        <MenuButton pressed={editing} onClick={() => setEditing((v) => !v)}>
          <NotebookPen aria-hidden="true" />
          {highlight.note ? "Edit" : "Note"}
        </MenuButton>
        <MenuButton onClick={() => copy.copy(highlight.quote)}>
          {copy.copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copy.copied ? "Copied" : "Copy"}
        </MenuButton>
        <MenuButton danger disabled={busy} onClick={onDelete} label="Delete highlight">
          <Trash2 aria-hidden="true" />
        </MenuButton>
      </div>

      {editing ? (
        <form
          className="p-1.5 pt-2"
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
            placeholder="Add a note… use #tags to group ideas"
            rows={3}
            maxLength={5000}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onSaveNote(note);
            }}
            className="w-full rounded-control border border-border bg-page px-3 py-2 font-sans text-sm outline-none focus:border-fg-muted"
          />
          <div className="mt-1.5 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-full px-3 text-sm text-fg-secondary hover:bg-soft"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-8 rounded-full bg-inverse px-4 text-sm font-medium text-fg-inverse disabled:opacity-60"
            >
              Save note
            </button>
          </div>
        </form>
      ) : highlight.note ? (
        <p className="px-2.5 pt-1.5 pb-2 text-sm whitespace-pre-wrap text-fg-secondary">
          {highlight.note}
        </p>
      ) : null}
    </div>
  );
}

const SWATCHES: Record<HighlightColor, string> = {
  yellow: "bg-hl-yellow",
  green: "bg-hl-green",
  blue: "bg-hl-blue",
  pink: "bg-hl-pink",
};

type ColorSwatchesProps = {
  active?: HighlightColor;
  disabled: boolean;
  onPick: (color: HighlightColor) => void;
};

function ColorSwatches({ active, disabled, onPick }: ColorSwatchesProps) {
  return (
    <div className="flex gap-1 px-1">
      {HIGHLIGHT_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          disabled={disabled}
          aria-label={`Highlight ${color}`}
          title={`Highlight ${color}`}
          aria-pressed={active === color}
          onClick={() => onPick(color)}
          className={cn(
            "size-7 rounded-full border border-border transition-transform hover:scale-110",
            SWATCHES[color],
            active === color && "ring-2 ring-fg ring-offset-1 ring-offset-surface-solid",
          )}
        />
      ))}
    </div>
  );
}

function Divider() {
  return <span aria-hidden="true" className="mx-0.5 h-6 w-px bg-border" />;
}

type MenuButtonProps = React.PropsWithChildren<{
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  danger?: boolean;
  label?: string;
}>;

function MenuButton({ onClick, disabled, pressed, danger, label, children }: MenuButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      className={cn(
        "flex h-8 items-center gap-1.5 rounded-full px-2.5 text-sm text-fg-secondary transition-colors hover:bg-soft hover:text-fg disabled:opacity-50 [&_svg]:size-4",
        pressed && "bg-soft text-fg",
        danger && "hover:text-danger",
      )}
    >
      {children}
    </button>
  );
}

function singleWord(text: string) {
  const trimmed = text.trim();
  return /^[\p{L}'’-]{2,40}$/u.test(trimmed) ? trimmed : null;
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
  const above = rect.top > 150;
  const left = Math.min(Math.max(rect.left + rect.width / 2, 185), window.innerWidth - 185);
  return above
    ? { left, top: rect.top - 10, transform: "translate(-50%, -100%)" }
    : { left, top: rect.bottom + 10, transform: "translateX(-50%)" };
}

import { Keyboard, X } from "lucide-react";
import { useEffect, useState } from "react";

const SEEN_KEY = "pdf-reader:shortcut-hint-seen";
const DISMISS_EVENT = "pdf-reader:shortcut-hint-dismiss";
const SHOW_AFTER_MS = 1500;
const HIDE_AFTER_MS = 12_000;

/** Remember the hint was seen (called once a reader uses any shortcut). */
export function dismissShortcutHint() {
  try {
    if (localStorage.getItem(SEEN_KEY)) return;
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    // Storage blocked: the hint just shows again next time.
  }
  window.dispatchEvent(new Event(DISMISS_EVENT));
}

function seen() {
  try {
    return Boolean(localStorage.getItem(SEEN_KEY));
  } catch {
    return true;
  }
}

type ShortcutHintProps = {
  onOpenControls: () => void;
};

/**
 * First-visit tip on devices with a keyboard: "Press ? for controls".
 * Shown once; it goes away for good when dismissed or a shortcut is used.
 */
export default function ShortcutHint({ onOpenControls }: ShortcutHintProps) {
  const [visible, setVisible] = useState(false);

  useEffect(function showHintOnFirstVisit() {
    // Touch-only devices have no keyboard shortcuts to learn.
    if (seen() || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const show = window.setTimeout(() => setVisible(true), SHOW_AFTER_MS);
    const hide = window.setTimeout(() => setVisible(false), SHOW_AFTER_MS + HIDE_AFTER_MS);
    const onDismiss = () => setVisible(false);
    window.addEventListener(DISMISS_EVENT, onDismiss);
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(hide);
      window.removeEventListener(DISMISS_EVENT, onDismiss);
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 left-1/2 z-30 flex -translate-x-1/2 animate-in items-center gap-1 rounded-full bg-inverse py-1.5 pr-1.5 pl-4 text-sm text-fg-inverse shadow-popover duration-300 fade-in-0 slide-in-from-bottom-2"
    >
      <Keyboard aria-hidden="true" className="mr-1 size-4 opacity-80" />
      <span>
        Press{" "}
        <kbd className="mx-0.5 rounded-md bg-fg-inverse/15 px-1.5 py-0.5 font-sans text-xs">?</kbd>{" "}
        for keyboard controls
      </span>
      <button
        type="button"
        onClick={() => {
          dismissShortcutHint();
          onOpenControls();
        }}
        className="ml-2 rounded-full bg-fg-inverse/15 px-3 py-1 text-xs font-medium hover:bg-fg-inverse/25"
      >
        Show
      </button>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={dismissShortcutHint}
        className="grid size-7 place-items-center rounded-full hover:bg-fg-inverse/15 [&_svg]:size-3.5"
      >
        <X aria-hidden="true" />
      </button>
    </div>
  );
}

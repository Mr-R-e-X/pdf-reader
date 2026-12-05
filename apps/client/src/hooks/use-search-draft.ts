import { useEffect, useState } from "react";

const COMMIT_AFTER_MS = 250;

/**
 * A search box's text, kept in step with a committed value (the URL): typing
 * updates the draft at once and commits it after a short pause; when the
 * committed value changes elsewhere (back button, a link, "clear"), the draft
 * follows. That catch-up happens while rendering, React's pattern for
 * adjusting state to a prop, so there's no extra render with stale text.
 */
export function useSearchDraft(committed: string, onCommit: (value: string) => void) {
  const [draft, setDraft] = useState(committed);
  const [lastCommitted, setLastCommitted] = useState(committed);
  if (committed !== lastCommitted) {
    setLastCommitted(committed);
    setDraft(committed);
  }

  useEffect(
    function commitAfterPause() {
      if (draft === committed) return;
      const timer = window.setTimeout(() => onCommit(draft), COMMIT_AFTER_MS);
      return () => window.clearTimeout(timer);
    },
    [draft, committed, onCommit],
  );

  return [draft, setDraft] as const;
}

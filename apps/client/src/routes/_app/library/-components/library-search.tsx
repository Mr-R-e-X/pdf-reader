import { Search } from "lucide-react";
import { useEffect, useState } from "react";

type LibrarySearchProps = {
  value: string;
  documents: number;
  highlights: number;
  onChange: (value: string) => void;
};

/** Underline search field; updates the URL after a short pause. */
export default function LibrarySearch({
  value,
  documents,
  highlights,
  onChange,
}: LibrarySearchProps) {
  const [draft, setDraft] = useState(value);

  useEffect(
    function syncDraftFromUrl() {
      setDraft(value);
    },
    [value],
  );

  useEffect(
    function commitSearchAfterPause() {
      if (draft === value) return;
      const timer = window.setTimeout(() => onChange(draft), 250);
      return () => window.clearTimeout(timer);
    },
    [draft, value, onChange],
  );

  const docs = `${documents} document${documents === 1 ? "" : "s"}`;
  const placeholder =
    highlights > 0
      ? `Search ${docs} and ${highlights} highlight${highlights === 1 ? "" : "s"}`
      : `Search ${docs}`;

  return (
    <label className="flex w-full items-center gap-2.5 border-b border-border px-0.5 py-2 text-fg-muted focus-within:border-fg-muted sm:w-80 [&_svg]:size-5">
      <Search aria-hidden="true" />
      <input
        type="search"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={placeholder}
        aria-label="Search library"
        className="w-full bg-transparent text-base text-fg outline-none placeholder:text-fg-muted"
      />
    </label>
  );
}

import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { HIGHLIGHT_COLORS, type HighlightColor } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { NotebookSearch } from "../index";

const SWATCH: Record<HighlightColor, string> = {
  yellow: "bg-hl-yellow",
  green: "bg-hl-green",
  blue: "bg-hl-blue",
  pink: "bg-hl-pink",
};

type NotebookFiltersProps = {
  search: NotebookSearch;
  documents: Array<{ id: string; title: string; count: number }>;
  tags: string[];
  total: number;
  shown: number;
  onChange: (patch: Partial<NotebookSearch>) => void;
};

export default function NotebookFilters({
  search,
  documents,
  tags,
  total,
  shown,
  onChange,
}: NotebookFiltersProps) {
  const [draft, setDraft] = useState(search.q ?? "");

  useEffect(
    function syncDraftFromUrl() {
      setDraft(search.q ?? "");
    },
    [search.q],
  );

  useEffect(
    function commitSearchAfterPause() {
      if (draft === (search.q ?? "")) return;
      const timer = window.setTimeout(() => onChange({ q: draft || undefined }), 250);
      return () => window.clearTimeout(timer);
    },
    [draft, search.q, onChange],
  );

  return (
    <div className="mb-10 flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <label className="flex w-full items-center gap-2.5 border-b border-border py-2 text-fg-muted focus-within:border-fg-muted sm:w-80 [&_svg]:size-5">
          <Search aria-hidden="true" />
          <input
            type="search"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`Search ${total} highlight${total === 1 ? "" : "s"}`}
            aria-label="Search highlights"
            className="w-full bg-transparent text-base text-fg outline-none placeholder:text-fg-muted"
          />
        </label>
        <Select
          items={[
            { value: "all", label: "All documents" },
            ...documents.map((d) => ({ value: d.id, label: d.title })),
          ]}
          value={search.doc ?? "all"}
          onValueChange={(value) =>
            onChange({ doc: value && value !== "all" ? String(value) : undefined })
          }
        >
          <SelectTrigger
            aria-label="Document"
            className="h-9 max-w-64 rounded-full bg-surface-solid px-3.5 text-fg-secondary"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false} align="start" className="min-w-56">
            <SelectItem value="all">All documents</SelectItem>
            {documents.map((d) => (
              <SelectItem key={d.id} value={d.id}>
                <span className="truncate">{d.title}</span>
                <span className="ml-auto pl-3 text-xs text-fg-muted tabular-nums">{d.count}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-1.5" role="group" aria-label="Color">
          {HIGHLIGHT_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={`Only ${color}`}
              aria-pressed={search.color === color}
              onClick={() => onChange({ color: search.color === color ? undefined : color })}
              className={cn(
                "size-6 rounded-full border border-border",
                SWATCH[color],
                search.color === color && "ring-2 ring-fg ring-offset-2 ring-offset-page",
              )}
            />
          ))}
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-fg-secondary">
          <input
            type="checkbox"
            checked={Boolean(search.notesOnly)}
            onChange={(e) => onChange({ notesOnly: e.target.checked || undefined })}
            className="size-4 accent-accent"
          />
          With notes only
        </label>
        <span className="text-sm text-fg-muted sm:ml-auto" aria-live="polite">
          {shown === total ? `${total} highlight${total === 1 ? "" : "s"}` : `${shown} of ${total}`}
        </span>
      </div>
      {tags.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <button
              key={tag}
              type="button"
              aria-pressed={search.tag === tag}
              onClick={() => onChange({ tag: search.tag === tag ? undefined : tag })}
              className={cn(
                "rounded-full px-3 py-1 text-xs transition-colors",
                search.tag === tag
                  ? "bg-inverse text-fg-inverse"
                  : "bg-soft text-fg-secondary hover:text-fg",
              )}
            >
              #{tag}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

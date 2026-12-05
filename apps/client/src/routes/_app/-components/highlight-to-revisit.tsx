import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import type { NotebookHighlight } from "@/lib/api";
import { cn } from "@/lib/utils";
import { relativeTime } from "@/lib/format";

const PICKS = 4;

type HighlightToRevisitProps = {
  highlights: NotebookHighlight[];
};

/** A few highlights to reread, picked once per day. */
export default function HighlightToRevisit({ highlights }: HighlightToRevisitProps) {
  const picks = useMemo(() => pickForToday(highlights, PICKS), [highlights]);
  const [index, setIndex] = useState(0);
  const h = picks[Math.min(index, picks.length - 1)];
  if (!h) return null;

  return (
    <section aria-labelledby="revisit-label">
      <p id="revisit-label" className="label mb-3">
        A highlight to revisit
      </p>
      <Link
        to="/read/$documentId"
        params={{ documentId: h.document.id }}
        search={{ at: `${h.startSeq}:${h.startOffset}` }}
        className="group block"
      >
        <blockquote className="font-serif text-xl leading-normal font-light text-fg italic before:mb-2 before:block before:font-serif before:text-6xl before:leading-[0.6] before:font-normal before:text-accent before:not-italic before:content-['“'] sm:text-2xl">
          <span className="line-clamp-6 group-hover:underline group-hover:decoration-border-strong group-hover:underline-offset-4">
            {h.quote}
          </span>
        </blockquote>
        <p className="mt-4 text-sm text-fg-muted">
          {h.document.title}
          {h.section ? ` · ${h.section.text}` : ""} · highlighted {relativeTime(h.createdAt)}
        </p>
      </Link>
      {picks.length > 1 ? (
        <div className="mt-[18px] flex gap-1.5">
          {picks.map((p, i) => (
            <button
              key={p.id}
              type="button"
              aria-label={`Highlight ${i + 1} of ${picks.length}`}
              aria-current={i === index}
              onClick={() => setIndex(i)}
              className={cn(
                "h-1.5 rounded-full transition-all",
                i === index ? "w-[18px] bg-fg" : "w-1.5 bg-border hover:bg-fg-muted",
              )}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}

/** Stable for the day: a seeded shuffle keyed on today's date. */
function pickForToday(highlights: NotebookHighlight[], count: number) {
  const today = new Date().toDateString();
  let seed = 0;
  for (let i = 0; i < today.length; i++) seed = (seed * 31 + today.charCodeAt(i)) | 0;
  const random = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const pool = highlights.filter((h) => h.quote.trim().length > 20);
  const list = pool.length > 0 ? pool : highlights;
  const shuffled = [...list];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  return shuffled.slice(0, count);
}

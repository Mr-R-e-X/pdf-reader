import { Link } from "@tanstack/react-router";
import BookCover from "@/components/book-cover";
import ProgressRing from "@/components/progress-ring";
import { thumbnailUrl, type LibraryItem } from "@/lib/api";
import { documentTitle, timeLeftLabel } from "@/lib/library";

type NightstandShelfProps = {
  items: LibraryItem[];
  total: number;
};

/** "On the nightstand": the documents being read right now. */
export default function NightstandShelf({ items, total }: NightstandShelfProps) {
  return (
    <section aria-labelledby="nightstand" className="mb-10 sm:mb-16">
      <p className="label mb-4 flex justify-between sm:mb-[18px]">
        <span id="nightstand">On the nightstand</span>
        <span>{total} in progress</span>
      </p>
      <div className="-mx-5 flex snap-x gap-3.5 overflow-x-auto px-5 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-7 sm:overflow-visible sm:px-0">
        {items.map((item, i) => (
          // Phones scroll through all three; the two-column grid shows two.
          <ShelfCard key={item.id} item={item} className={i >= 2 ? "sm:hidden" : ""} />
        ))}
      </div>
    </section>
  );
}

type ShelfCardProps = {
  item: LibraryItem;
  className?: string;
};

function ShelfCard({ item, className }: ShelfCardProps) {
  const title = documentTitle(item);
  const pct = Math.round(item.progress * 100);
  const left = timeLeftLabel(item.minutesLeft);
  return (
    <Link
      to="/read/$documentId"
      params={{ documentId: item.id }}
      className={`flex flex-[0_0_280px] snap-start items-center gap-[18px] rounded bg-surface p-[18px] transition-colors hover:bg-surface-solid ${className ?? ""}`}
    >
      <BookCover
        id={item.id}
        title={title}
        size="sm"
        thumbnailSrc={item.hasThumbnail ? thumbnailUrl(item.id) : null}
        color={item.coverColor}
        className="w-18.5 shrink-0"
      />
      <div className="min-w-0">
        <h3 className="line-clamp-2 font-serif text-lg leading-snug">{title}</h3>
        <p className="mt-1 mb-2.5 truncate text-xs text-fg-muted">
          {item.sectionTitle ?? (item.pageCount ? `${item.pageCount} pages` : "")}
        </p>
        <div className="flex items-center gap-2 text-sm whitespace-nowrap text-fg-secondary">
          <ProgressRing value={item.progress} size={26} stroke={2.5} />
          <span>
            <b className="font-medium">{pct}%</b>
            {left ? ` · ${left}` : null}
          </span>
        </div>
      </div>
    </Link>
  );
}

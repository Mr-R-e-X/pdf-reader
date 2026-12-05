import { Link } from "@tanstack/react-router";
import BookCover from "@/components/book-cover";
import { buttonClasses } from "@/components/ui/button";
import ProgressRing from "@/components/progress-ring";
import { thumbnailUrl, type StatsSummary } from "@/lib/api";
import { aboutMinutes } from "@/lib/format";

type ContinueReadingProps = {
  item: StatsSummary["continue"];
};

/** Big cover plus where you left off. */
export default function ContinueReading({ item }: ContinueReadingProps) {
  if (!item) {
    return (
      <section className="my-10 rounded-card bg-surface p-6 sm:my-16 sm:p-8">
        <p className="label mb-3">Continue</p>
        <h2 className="font-serif text-2xl">Nothing on the nightstand yet.</h2>
        <p className="mt-2 text-fg-secondary">
          Add a PDF from the dock below. It will be reflowed into a readable book.
        </p>
      </section>
    );
  }

  const pct = Math.round(item.progress * 100);
  const where = [
    item.section ? item.section.text : null,
    item.page && item.pageCount ? `page ${item.page} of ${item.pageCount}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const left = aboutMinutes(item.minutesLeft);

  return (
    <section className="my-8 grid grid-cols-[110px_1fr] items-start gap-5 sm:my-14 sm:mb-16 sm:grid-cols-[200px_1fr] sm:items-center sm:gap-12">
      <Link to="/read/$documentId" params={{ documentId: item.documentId }} tabIndex={-1}>
        <BookCover
          id={item.documentId}
          title={item.title}
          size="lg"
          thumbnailSrc={item.hasThumbnail ? thumbnailUrl(item.documentId) : null}
          color={item.coverColor}
        />
      </Link>
      <div className="min-w-0">
        <p className="label mb-3">Continue</p>
        <h2 className="font-serif text-xl leading-tight tracking-tight sm:text-3xl">
          {item.title}
        </h2>
        {where ? (
          <p className="mt-1.5 mb-3.5 text-sm text-fg-secondary sm:mt-2 sm:mb-6">{where}</p>
        ) : null}
        <div className="flex items-center gap-[18px]">
          <ProgressRing value={item.progress} size={64} className="max-sm:hidden" />
          <ProgressRing value={item.progress} size={46} className="sm:hidden" />
          <div>
            <b className="block font-serif text-xl leading-none font-normal sm:text-2xl">{pct}%</b>
            {left ? <span className="text-sm text-fg-muted">{left} left</span> : null}
          </div>
        </div>
        <Link
          to="/read/$documentId"
          params={{ documentId: item.documentId }}
          className={buttonClasses({ variant: "secondary", className: "mt-4 sm:mt-7" })}
        >
          Open where I left off
        </Link>
      </div>
    </section>
  );
}

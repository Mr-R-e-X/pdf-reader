import { Link } from "@tanstack/react-router";
import { Check, LoaderCircle, Lock, TriangleAlert } from "lucide-react";
import BookCover from "@/components/book-cover";
import ProgressRing from "@/components/progress-ring";
import { thumbnailUrl, type LibraryItem } from "@/lib/api";
import { documentTitle, readingState } from "@/lib/library";
import AddPdfTile from "./add-pdf-tile";
import DocumentActions from "./document-actions";
import { documentDragProps } from "./library-folders";

type LibraryGridProps = {
  items: LibraryItem[];
  showAddTile: boolean;
  /** New PDFs go into this folder (the one open). */
  folderId?: string;
};

export default function LibraryGrid({ items, showAddTile, folderId }: LibraryGridProps) {
  return (
    <ul className="grid grid-cols-2 gap-x-[18px] gap-y-8 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] sm:gap-x-7 sm:gap-y-10">
      {showAddTile ? (
        <li>
          <AddPdfTile folderId={folderId} />
        </li>
      ) : null}
      {items.map((item) => (
        <li key={item.id} {...documentDragProps(item.id)}>
          <LibraryTile item={item} />
        </li>
      ))}
    </ul>
  );
}

type LibraryTileProps = {
  item: LibraryItem;
};

function LibraryTile({ item }: LibraryTileProps) {
  const title = documentTitle(item);
  const byline = item.pageCount ? `${item.pageCount} pages` : undefined;

  if (item.status !== "completed") {
    const failed = item.status === "failed";
    return (
      <div className="group relative">
        <BookCover id={item.id} title={title} muted>
          {item.isPrivate ? <PrivateMark /> : null}
          <span className="absolute inset-0 grid place-items-center text-fg-muted [&_svg]:size-7">
            {failed ? (
              <TriangleAlert aria-hidden="true" />
            ) : (
              <LoaderCircle className="animate-spin" aria-hidden="true" />
            )}
          </span>
        </BookCover>
        <div className="absolute top-2.5 right-2.5">
          <DocumentActions item={item} title={title} alwaysVisible={failed} />
        </div>
        <h4 className="mt-3.5 line-clamp-2 font-serif text-base leading-snug text-fg-secondary">
          {title}
        </h4>
        <p
          className={
            failed ? "mt-0.5 line-clamp-2 text-xs text-danger" : "mt-0.5 text-xs text-fg-muted"
          }
          title={failed ? (item.error ?? undefined) : undefined}
        >
          {failed ? (item.error ?? "Couldn’t read this PDF") : "Preparing…"}
        </p>
      </div>
    );
  }

  const state = readingState(item);
  const pct = Math.round(item.progress * 100);

  return (
    <div className="group relative">
      <Link
        to="/read/$documentId"
        params={{ documentId: item.id }}
        // The cover carries the title; name the link for screen readers.
        aria-label={`${title}, ${state === "unread" ? "unread" : state === "finished" ? "finished" : `${pct}% read`}${item.isPrivate ? ", private" : ""}`}
        title={title}
        className="block"
      >
        <BookCover
          id={item.id}
          title={title}
          byline={byline}
          thumbnailSrc={item.hasThumbnail ? thumbnailUrl(item.id) : null}
          color={item.coverColor}
        >
          {state === "reading" ? (
            // The ring sits inset inside the disc so the arc never meets its edge.
            <span
              aria-label={`${pct}% read`}
              className="absolute top-2.5 right-2.5 grid size-10 place-items-center rounded-full bg-surface-solid text-fg shadow-sm"
            >
              <ProgressRing
                value={item.progress}
                size={32}
                stroke={2}
                className="[grid-area:1/1]"
              />
              <span className="text-xs leading-none font-medium tracking-tight tabular-nums [grid-area:1/1]">
                {pct}
              </span>
            </span>
          ) : null}
          {item.isPrivate ? <PrivateMark /> : null}
          {state === "finished" ? (
            <span className="absolute top-2.5 right-2.5 grid size-10 place-items-center rounded-full bg-surface-solid text-success shadow-sm [&_svg]:size-4">
              <Check aria-label="Finished" />
            </span>
          ) : null}
        </BookCover>
      </Link>
      <div className="absolute top-2.5 left-2.5">
        <DocumentActions item={item} title={title} />
      </div>
    </div>
  );
}

/**
 * Kept off phones when sharing. Under the top-left actions button, clear of
 * the title and byline at the foot of the cover.
 */
function PrivateMark() {
  return (
    <span
      title="Private: not shared with phones"
      className="absolute top-12 left-3 grid size-7 place-items-center rounded-full bg-surface-solid/90 text-fg-secondary shadow-sm [&_svg]:size-3.5"
    >
      <Lock aria-hidden="true" />
      <span className="sr-only">Private</span>
    </span>
  );
}

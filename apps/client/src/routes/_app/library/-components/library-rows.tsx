import { Link } from "@tanstack/react-router";
import { LoaderCircle, Lock, TriangleAlert } from "lucide-react";
import BookCover from "@/components/book-cover";
import ProgressRing from "@/components/progress-ring";
import { thumbnailUrl, type LibraryItem } from "@/lib/api";
import { documentTitle, readingState } from "@/lib/library";
import DocumentActions from "./document-actions";
import { documentDragProps } from "./library-folders";

type LibraryRowsProps = {
  items: LibraryItem[];
  emptyText: string;
};

/** Minimal list view: one line per document, actions on hover. */
export default function LibraryRows({ items, emptyText }: LibraryRowsProps) {
  if (items.length === 0) {
    return <p className="text-fg-muted">{emptyText}</p>;
  }
  return (
    <ul className="border-t border-border">
      {items.map((item) => (
        <LibraryRow key={item.id} item={item} />
      ))}
    </ul>
  );
}

type LibraryRowProps = {
  item: LibraryItem;
};

function LibraryRow({ item }: LibraryRowProps) {
  const title = documentTitle(item);
  const state = readingState(item);
  const ready = item.status === "completed";

  const body = (
    <>
      <BookCover
        id={item.id}
        title={title}
        size="sm"
        muted={!ready}
        thumbnailSrc={item.hasThumbnail ? thumbnailUrl(item.id) : null}
        color={item.coverColor}
        className="w-9 shrink-0"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-serif text-base">{title}</span>
        <span className="block truncate text-xs text-fg-muted">
          {item.status === "processing" ? "Preparing…" : null}
          {item.status === "failed" ? <span className="text-danger">{item.error}</span> : null}
          {ready ? `${item.pageCount ?? "?"} pages` : null}
          {item.isPrivate ? (
            <span title="Not shared with phones">
              {" · "}
              <Lock aria-hidden="true" className="inline size-3 align-[-1px]" /> Private
            </span>
          ) : null}
        </span>
      </span>
    </>
  );

  return (
    <li
      className="group flex items-center gap-4 border-b border-border py-3"
      {...documentDragProps(item.id)}
    >
      {ready ? (
        <Link
          to="/read/$documentId"
          params={{ documentId: item.id }}
          className="flex min-w-0 flex-1 items-center gap-4"
        >
          {body}
        </Link>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-4 text-fg-secondary">{body}</span>
      )}
      <span className="flex w-28 items-center justify-end gap-2 text-xs text-fg-secondary tabular-nums [&_svg]:size-4">
        {item.status === "processing" ? (
          <LoaderCircle className="animate-spin" aria-hidden="true" />
        ) : null}
        {item.status === "failed" ? (
          <TriangleAlert className="text-danger" aria-hidden="true" />
        ) : null}
        {ready && state === "reading" ? (
          <>
            <ProgressRing value={item.progress} size={20} stroke={2} />
            {Math.round(item.progress * 100)}%
          </>
        ) : null}
        {ready && state === "finished" ? "Finished" : null}
        {ready && state === "unread" ? <span className="text-fg-muted">Unread</span> : null}
      </span>
      <DocumentActions item={item} title={title} alwaysVisible={item.status === "failed"} />
    </li>
  );
}

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { BookOpen, LoaderCircle, Trash2, TriangleAlert } from "lucide-react";
import { deleteDocument, type LibraryItem } from "@/lib/api";
import { libraryQuery } from "@/queries/document";

type LibraryListProps = {
  items: LibraryItem[];
};

export default function LibraryList({ items }: LibraryListProps) {
  if (items.length === 0) {
    return <p className="library-empty">Your library is empty. Add a PDF to start reading.</p>;
  }

  return (
    <ul className="library">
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
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => deleteDocument(item.id),
    onSuccess: () => queryClient.refetchQueries({ queryKey: libraryQuery().queryKey }),
  });

  // Inline confirmation: window.confirm() is blocked in some embedded browsers
  // (it returns false without showing anything).
  const [confirming, setConfirming] = useState(false);

  useEffect(
    function cancelConfirmationOnEscape() {
      if (!confirming) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") setConfirming(false);
      };
      document.addEventListener("keydown", onKey);
      return () => document.removeEventListener("keydown", onKey);
    },
    [confirming],
  );

  const title = item.filename.replace(/\.pdf$/i, "");

  return (
    <li className="library-row">
      {item.status === "completed" ? (
        <Link to="/read/$documentId" params={{ documentId: item.id }} className="library-title">
          <BookOpen aria-hidden="true" className="icon" />
          <span>{title}</span>
        </Link>
      ) : (
        <span className="library-title is-muted">
          {item.status === "processing" ? (
            <LoaderCircle aria-hidden="true" className="icon spin" />
          ) : (
            <TriangleAlert aria-hidden="true" className="icon" />
          )}
          <span>{title}</span>
        </span>
      )}

      <span className="library-meta">
        {item.status === "processing" ? "Preparing…" : null}
        {item.status === "failed" ? <span className="error-text">{item.error}</span> : null}
        {item.status === "completed" ? (
          <>
            {item.pageCount} pages · {Math.round(item.progress * 100)}% read
          </>
        ) : null}
      </span>

      {item.status === "completed" ? (
        <span className="library-progress" aria-hidden="true">
          <span style={{ width: `${Math.round(item.progress * 100)}%` }} />
        </span>
      ) : null}

      {confirming ? (
        <span className="library-confirm" role="group" aria-label={`Delete ${title}?`}>
          <span>Delete with its bookmarks and highlights?</span>
          <button
            type="button"
            className="button danger-button"
            onClick={() => remove.mutate()}
            disabled={remove.isPending}
            // Focus the destructive choice the user just asked for.
            autoFocus
          >
            {remove.isPending ? "Deleting…" : "Delete"}
          </button>
          <button
            type="button"
            className="button"
            onClick={() => setConfirming(false)}
            disabled={remove.isPending}
          >
            Cancel
          </button>
        </span>
      ) : (
        <button
          type="button"
          className="icon-button library-delete"
          onClick={() => setConfirming(true)}
          aria-label={`Delete ${title}`}
          title="Delete"
        >
          <Trash2 aria-hidden="true" className="icon" />
        </button>
      )}
      {remove.isError ? (
        <span className="error-text" role="alert">
          {remove.error.message}
        </span>
      ) : null}
    </li>
  );
}

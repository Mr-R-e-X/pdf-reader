import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { buttonClasses } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import NotFound from "@/components/not-found";
import { ApiError, type TextPosition } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { annotationsQuery, documentOutlineQuery, documentPagesQuery } from "@/queries/document";
import Reader from "./-components/reader";
import { windowAround } from "./-components/use-paged-blocks";

type ReaderSearch = {
  /** Deep link to a text position, "seq:offset" (e.g. from the Notebook). */
  at?: string;
};

export const Route = createFileRoute("/read/$documentId/")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): ReaderSearch =>
    typeof search.at === "string" && /^\d+:\d+$/.test(search.at) ? { at: search.at } : {},
  beforeLoad: ({ context, location }) => requireUser(context.queryClient, location.href),
  loaderDeps: ({ search }) => ({ at: search.at }),
  loader: async ({ context, params, deps }) => {
    const { queryClient } = context;
    try {
      const [outline, annotations] = await Promise.all([
        queryClient.ensureQueryData(documentOutlineQuery(params.documentId)),
        queryClient.ensureQueryData(annotationsQuery(params.documentId)),
      ]);
      // Start fetching the opening window of text (the reader picks it up).
      const start = parseAt(deps.at) ?? annotations.progress;
      const page = (start ? outline.blocks[start.seq]?.pageStart : undefined) ?? 1;
      const w = windowAround(page, outline.pageCount);
      void queryClient.prefetchQuery(documentPagesQuery(params.documentId, w.from, w.to));
    } catch {
      // The page shows the error from its queries.
    }
  },
  head: () => ({ meta: [{ title: "Reading · Margin" }] }),
  component: ReaderPage,
});

function parseAt(at: string | undefined): TextPosition | null {
  if (!at) return null;
  const [seq, offset] = at.split(":").map(Number);
  return Number.isFinite(seq) && Number.isFinite(offset) ? { seq: seq!, offset: offset! } : null;
}

function ReaderPage() {
  const { documentId } = Route.useParams();
  const { at } = Route.useSearch();
  const outline = useQuery(documentOutlineQuery(documentId));
  const annotations = useQuery(annotationsQuery(documentId));

  if (outline.status === "error" || annotations.status === "error") {
    const error = outline.error ?? annotations.error;
    // 404: not this user's (or deleted); 400: not a valid document id.
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) {
      return (
        <NotFound
          title="This document isn’t in your library."
          description="It may have been removed, or the link belongs to another account."
        />
      );
    }
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-5 px-6">
        <p role="alert" className="font-serif text-xl">
          {error?.message ?? "Couldn’t open this document."}
        </p>
        <Link to="/library" className={buttonClasses()}>
          Back to library
        </Link>
      </main>
    );
  }
  if (outline.status === "pending" || annotations.status === "pending") {
    return (
      <main className="grid min-h-dvh place-items-center text-fg-muted">
        <span className="flex items-center gap-3">
          <Spinner label="Opening book" /> Opening book…
        </span>
      </main>
    );
  }
  return (
    <Reader
      key={documentId}
      documentId={documentId}
      outline={outline.data}
      annotations={annotations.data}
      initialPosition={parseAt(at) ?? annotations.data.progress}
    />
  );
}

import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { buttonClasses } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { TextPosition } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { annotationsQuery, documentContentQuery } from "@/queries/document";
import Reader from "./-components/reader";

type ReaderSearch = {
  /** Deep link to a text position, "seq:offset" (e.g. from the Notebook). */
  at?: string;
};

export const Route = createFileRoute("/read/$documentId/")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): ReaderSearch =>
    typeof search.at === "string" && /^\d+:\d+$/.test(search.at) ? { at: search.at } : {},
  beforeLoad: async ({ location }) => ({ user: await requireUser(location.href) }),
  loader: ({ context, params }) =>
    Promise.all([
      context.queryClient.ensureQueryData(documentContentQuery(params.documentId)),
      context.queryClient.ensureQueryData(annotationsQuery(params.documentId)),
    ]).catch(() => undefined),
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
  const content = useQuery(documentContentQuery(documentId));
  const annotations = useQuery(annotationsQuery(documentId));

  if (content.status === "error" || annotations.status === "error") {
    const error = content.error ?? annotations.error;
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
  if (content.status === "pending" || annotations.status === "pending") {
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
      content={content.data}
      annotations={annotations.data}
      initialPosition={parseAt(at) ?? annotations.data.progress}
    />
  );
}

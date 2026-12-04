import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
  ListTree,
  Type,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  createBookmark,
  createHighlight,
  deleteBookmark,
  deleteHighlight,
  figureUrl,
  saveProgress,
  updateHighlight,
  type Annotations,
  type DocumentContent,
  type HighlightColor,
} from "@/lib/api";
import { requireUser } from "@/lib/session";
import { annotationsQuery, documentContentQuery } from "@/queries/document";
import AnnotationsPanel from "./-components/annotations-panel";
import ReaderSettingsPanel, { MARGIN_PX, useReaderSettings } from "./-components/reader-settings";
import ReaderView, {
  type ReaderHandle,
  type ReaderLocation,
  type ReaderSelection,
} from "./-components/reader-view";
import SelectionMenu, { HighlightPopover } from "./-components/selection-menu";
import readerCss from "./-reader.css?url";

const PROGRESS_SAVE_DELAY = 800;

export const Route = createFileRoute("/read/$documentId/")({
  ssr: false,
  beforeLoad: async ({ location }) => ({ user: await requireUser(location.href) }),
  loader: ({ context, params }) =>
    Promise.all([
      context.queryClient.ensureQueryData(documentContentQuery(params.documentId)),
      context.queryClient.ensureQueryData(annotationsQuery(params.documentId)),
    ]).catch(() => undefined),
  head: () => ({
    meta: [{ title: "Reading | PDF Reader" }],
    links: [{ rel: "stylesheet", href: readerCss }],
  }),
  component: ReaderPage,
});

function ReaderPage() {
  const { documentId } = Route.useParams();
  const content = useQuery(documentContentQuery(documentId));
  const annotations = useQuery(annotationsQuery(documentId));

  if (content.status === "error" || annotations.status === "error") {
    const error = content.error ?? annotations.error;
    return (
      <main className="page">
        <p className="error" role="alert">
          {error?.message ?? "Couldn’t open this document."}
        </p>
        <Link to="/" className="button">
          Back to library
        </Link>
      </main>
    );
  }
  if (content.status === "pending" || annotations.status === "pending") {
    return (
      <main className="page">
        <p role="status">Opening book…</p>
      </main>
    );
  }
  return <Reader documentId={documentId} content={content.data} annotations={annotations.data} />;
}

type ReaderProps = {
  documentId: string;
  content: DocumentContent;
  annotations: Annotations;
};

function Reader({ documentId, content, annotations }: ReaderProps) {
  const queryClient = useQueryClient();
  const readerRef = useRef<ReaderHandle>(null);
  const [settings, updateSettings] = useReaderSettings();
  const [location, setLocation] = useState<ReaderLocation | null>(null);
  const [selection, setSelection] = useState<ReaderSelection | null>(null);
  const [active, setActive] = useState<{ id: string; rect: DOMRect; editNote: boolean } | null>(
    null,
  );
  const [panelOpen, setPanelOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [zoomed, setZoomed] = useState<{ seq: number; src: string } | null>(null);
  // Initial position is read once; later changes come from the reader itself.
  const [initialPosition] = useState(annotations.progress);

  const refetchAnnotations = () =>
    queryClient.refetchQueries({ queryKey: annotationsQuery(documentId).queryKey });

  const addBookmark = useMutation({
    mutationFn: (seq: number) => createBookmark(documentId, { seq }),
    onSuccess: refetchAnnotations,
  });
  const removeBookmarks = useMutation({
    mutationFn: (ids: string[]) => Promise.all(ids.map((id) => deleteBookmark(documentId, id))),
    onSuccess: refetchAnnotations,
  });
  const addHighlight = useMutation({
    mutationFn: (input: { selection: ReaderSelection; color: HighlightColor; openNote: boolean }) =>
      createHighlight(documentId, {
        startSeq: input.selection.start.seq,
        startOffset: input.selection.start.offset,
        endSeq: input.selection.end.seq,
        endOffset: input.selection.end.offset,
        color: input.color,
      }),
    onSuccess: async (highlight, input) => {
      await refetchAnnotations();
      document.getSelection()?.removeAllRanges();
      setSelection(null);
      if (input.openNote)
        setActive({ id: highlight.id, rect: input.selection.rect, editNote: true });
    },
  });
  const editHighlight = useMutation({
    mutationFn: (input: { id: string; color?: HighlightColor; note?: string | null }) =>
      updateHighlight(documentId, input.id, { color: input.color, note: input.note }),
    onSuccess: refetchAnnotations,
  });
  const removeHighlight = useMutation({
    mutationFn: (id: string) => deleteHighlight(documentId, id),
    onSuccess: async () => {
      await refetchAnnotations();
      setActive(null);
    },
  });

  useEffect(
    function saveReadingPositionAfterAPause() {
      if (!location) return;
      const { seq, offset } = location.position;
      const timer = window.setTimeout(() => {
        void saveProgress(documentId, { seq, offset }).catch(() => {
          // Progress is best-effort; the next page turn retries.
        });
      }, PROGRESS_SAVE_DELAY);
      return () => clearTimeout(timer);
    },
    [documentId, location?.position.seq, location?.position.offset],
  );

  const onHighlightClick = useCallback((id: string, rect: DOMRect) => {
    setSelection(null);
    setActive({ id, rect, editNote: false });
  }, []);

  // Bookmarks on screen: blocks that start on this page (or the page's first
  // block when one long paragraph fills it).
  const firstStartingSeq =
    location && location.position.offset > 0 && location.position.seq < location.endSeq
      ? location.position.seq + 1
      : location?.position.seq;
  const bookmarksHere = location
    ? annotations.bookmarks.filter((b) => b.seq >= firstStartingSeq! && b.seq <= location.endSeq)
    : [];

  function toggleBookmark() {
    if (!location || firstStartingSeq === undefined) return;
    if (bookmarksHere.length > 0) removeBookmarks.mutate(bookmarksHere.map((b) => b.id));
    else addBookmark.mutate(firstStartingSeq);
  }

  function jump(position: { seq: number; offset: number }) {
    readerRef.current?.goTo(position);
    if (window.matchMedia("(max-width: 720px)").matches) setPanelOpen(false);
  }

  const activeHighlight = active
    ? annotations.highlights.find((h) => h.id === active.id)
    : undefined;
  const currentBlock = location
    ? content.blocks.find((b) => b.seq === location.position.seq)
    : undefined;
  const bookmarkBusy = addBookmark.isPending || removeBookmarks.isPending;
  const title = content.filename.replace(/\.pdf$/i, "");

  return (
    <div
      className="reader"
      data-theme={settings.theme}
      data-font={settings.font}
      style={
        {
          "--reader-font-size": `${settings.fontSize}px`,
          "--reader-line-height": settings.lineHeight,
          "--reader-margin": `${MARGIN_PX[settings.margin]}px`,
        } as React.CSSProperties
      }
    >
      <header className="reader-bar">
        <Link to="/" className="icon-button" aria-label="Back to library" title="Library">
          <ArrowLeft aria-hidden="true" className="icon" />
        </Link>
        <span className="reader-title" title={content.filename}>
          {title}
        </span>
        <div className="reader-actions">
          <button
            type="button"
            className={`icon-button${panelOpen ? " is-active" : ""}`}
            onClick={() => setPanelOpen((v) => !v)}
            aria-label="Contents, bookmarks and notes"
            title="Contents & notes"
            aria-expanded={panelOpen}
          >
            <ListTree aria-hidden="true" className="icon" />
          </button>
          <button
            type="button"
            className={`icon-button${bookmarksHere.length > 0 ? " is-bookmarked" : ""}`}
            onClick={toggleBookmark}
            disabled={!location || bookmarkBusy}
            aria-pressed={bookmarksHere.length > 0}
            aria-label={bookmarksHere.length > 0 ? "Remove bookmark" : "Bookmark this page"}
            title={bookmarksHere.length > 0 ? "Remove bookmark" : "Bookmark this page"}
          >
            {bookmarksHere.length > 0 ? (
              <BookmarkCheck aria-hidden="true" className="icon" />
            ) : (
              <Bookmark aria-hidden="true" className="icon" />
            )}
          </button>
          <div className="settings-anchor">
            <button
              type="button"
              className={`icon-button${settingsOpen ? " is-active" : ""}`}
              onClick={() => setSettingsOpen((v) => !v)}
              aria-label="Display settings"
              title="Display settings"
              aria-expanded={settingsOpen}
            >
              <Type aria-hidden="true" className="icon" />
            </button>
            {settingsOpen ? (
              <DismissOnOutsideClick onDismiss={() => setSettingsOpen(false)}>
                <ReaderSettingsPanel settings={settings} onChange={updateSettings} />
              </DismissOnOutsideClick>
            ) : null}
          </div>
        </div>
      </header>

      <div className="reader-body">
        {panelOpen ? (
          <AnnotationsPanel
            blocks={content.blocks}
            annotations={annotations}
            currentSeq={location?.position.seq ?? 0}
            onJump={jump}
            onDeleteBookmark={(id) => removeBookmarks.mutate([id])}
            onDeleteHighlight={(id) => removeHighlight.mutate(id)}
            onClose={() => setPanelOpen(false)}
          />
        ) : null}

        <div className="reader-stage">
          {bookmarksHere.length > 0 ? <span className="page-ribbon" aria-hidden="true" /> : null}
          {content.blocks.length === 0 ? (
            <p className="reader-empty">
              No readable text was found in this PDF. It may be a scanned document.
            </p>
          ) : (
            <ReaderView
              ref={readerRef}
              blocks={content.blocks}
              figureSrc={(seq) => figureUrl(documentId, seq)}
              highlights={annotations.highlights}
              settings={settings}
              initialPosition={initialPosition}
              keyboardEnabled={!settingsOpen && !zoomed}
              onLocationChange={setLocation}
              onSelectionChange={setSelection}
              onHighlightClick={onHighlightClick}
              onFigureClick={(seq, src) => setZoomed({ seq, src })}
            />
          )}
        </div>
      </div>

      <footer className="reader-footer">
        <button
          type="button"
          className="icon-button"
          onClick={() => readerRef.current?.prev()}
          aria-label="Previous page"
        >
          <ChevronLeft aria-hidden="true" className="icon" />
        </button>
        <span className="reader-progress">
          {location ? (
            <>
              {settings.mode === "paged"
                ? `Page ${location.page + 1} of ${location.pageCount} · `
                : null}
              {Math.round(location.fraction * 100)}%
              {currentBlock ? (
                <span className="muted"> · PDF p. {currentBlock.pageStart}</span>
              ) : null}
            </>
          ) : (
            " "
          )}
        </span>
        <button
          type="button"
          className="icon-button"
          onClick={() => readerRef.current?.next()}
          aria-label="Next page"
        >
          <ChevronRight aria-hidden="true" className="icon" />
        </button>
        <span
          className="reader-bar-progress"
          style={{ width: `${(location?.fraction ?? 0) * 100}%` }}
        />
      </footer>

      {zoomed ? (
        <FigureLightbox
          src={zoomed.src}
          caption={captionFor(content, zoomed.seq)}
          onClose={() => setZoomed(null)}
        />
      ) : null}

      {selection && !active ? (
        <SelectionMenu
          rect={selection.rect}
          text={selection.text}
          busy={addHighlight.isPending}
          onHighlight={(color) => addHighlight.mutate({ selection, color, openNote: false })}
          onNote={() => addHighlight.mutate({ selection, color: "yellow", openNote: true })}
        />
      ) : null}

      {active && activeHighlight ? (
        <HighlightPopover
          key={active.id}
          rect={active.rect}
          highlight={activeHighlight}
          editNote={active.editNote}
          busy={editHighlight.isPending || removeHighlight.isPending}
          onColor={(color) => editHighlight.mutate({ id: active.id, color })}
          onSaveNote={(note) =>
            editHighlight.mutate(
              { id: active.id, note: note.trim() || null },
              { onSuccess: () => setActive(null) },
            )
          }
          onDelete={() => removeHighlight.mutate(active.id)}
          onClose={() => setActive(null)}
        />
      ) : null}

      {addHighlight.isError ||
      editHighlight.isError ||
      removeHighlight.isError ||
      addBookmark.isError ? (
        <div className="reader-toast" role="alert">
          {
            (
              addHighlight.error ??
              editHighlight.error ??
              removeHighlight.error ??
              addBookmark.error
            )?.message
          }
          <Button
            onClick={() => {
              addHighlight.reset();
              editHighlight.reset();
              removeHighlight.reset();
              addBookmark.reset();
            }}
          >
            Dismiss
          </Button>
        </div>
      ) : null}
    </div>
  );
}

type FigureLightboxProps = {
  src: string;
  caption: string | undefined;
  onClose: () => void;
};

/** Full-screen view of a figure; click anywhere or press Escape to close. */
function FigureLightbox({ src, caption, onClose }: FigureLightboxProps) {
  useEffect(
    function closeOnEscape() {
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") onClose();
      };
      document.addEventListener("keydown", onKey);
      return () => document.removeEventListener("keydown", onKey);
    },
    [onClose],
  );

  return (
    <div className="figure-lightbox" role="dialog" aria-label="Figure" onClick={onClose}>
      <img src={src} alt={caption ?? "Figure"} crossOrigin="use-credentials" />
      {caption ? <p>{caption}</p> : null}
    </div>
  );
}

/** The caption right after (or before) a figure block, if any. */
function captionFor(content: DocumentContent, seq: number): string | undefined {
  const near = [content.blocks[seq + 1], content.blocks[seq - 1]];
  return near.find((b) => b?.kind === "caption")?.text;
}

type DismissOnOutsideClickProps = React.PropsWithChildren<{ onDismiss: () => void }>;

function DismissOnOutsideClick({ onDismiss, children }: DismissOnOutsideClickProps) {
  const ref = useRef<HTMLDivElement>(null);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;

  useEffect(function closeOnOutsideClickOrEscape() {
    const onPointer = (e: PointerEvent) => {
      const anchor = ref.current?.parentElement;
      if (anchor && !anchor.contains(e.target as Node)) dismiss.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss.current();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return <div ref={ref}>{children}</div>;
}

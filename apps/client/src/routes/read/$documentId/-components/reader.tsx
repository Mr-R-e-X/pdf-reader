import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";
import {
  figureUrl,
  saveProgress,
  type Annotations,
  type DocumentOutline,
  type ReadingBlock,
  type TextPosition,
} from "@/lib/api";
import { documentTitle } from "@/lib/library";
import DisplaySettings from "./display-settings";
import FigureLightbox from "./figure-lightbox";
import NotebookDrawer from "./notebook-drawer";
import { buildIndex, pageBreaks, sectionAt, sectionSpan, trail, wordsAt } from "./outline";
import OutlinePane from "./outline-pane";
import ReaderHeader from "./reader-header";
import {
  FONT_SIZES,
  LINE_HEIGHT,
  MEASURE,
  THEMES,
  typefaceFamily,
  useReaderSettings,
} from "./reader-settings";
import ReaderTray from "./reader-tray";
import ReaderView, {
  type ReaderHandle,
  type ReaderLocation,
  type ReaderSelection,
} from "./reader-view";
import SearchPanel from "./search-panel";
import SectionProgressBar from "./section-progress-bar";
import SelectionMenu, { HighlightPopover } from "./selection-menu";
import ControlPanel from "./control-panel";
import ShortcutHint, { dismissShortcutHint } from "./shortcut-hint";
import { commandForKey, commandToFlash, isTyping, type ReaderCommand } from "./reader-commands";
import { useIdleChrome } from "./use-idle-chrome";
import { useReaderAnnotations } from "./use-reader-annotations";
import { usePagedBlocks } from "./use-paged-blocks";
import { useReadingSession } from "./use-reading-session";

const PROGRESS_SAVE_DELAY = 800;

type ReaderProps = {
  documentId: string;
  /** Every block's position and size; the text itself loads a few pages at a time. */
  outline: DocumentOutline;
  annotations: Annotations;
  /** Where to open: a deep link, else the saved position. */
  initialPosition: TextPosition | null;
};

/**
 * The reader: Quiet's chrome-less page, Folio's display settings and margin
 * notes, Broadsheet's section bar and notebook drawer, Study's outline,
 * breadcrumb and reading-time estimates.
 */
export default function Reader({ documentId, outline, annotations, initialPosition }: ReaderProps) {
  const readerRef = useRef<ReaderHandle>(null);
  const jumpedRef = useRef(false);
  const [settings, updateSettings] = useReaderSettings();
  const [location, setLocation] = useState<ReaderLocation | null>(null);
  const [selection, setSelection] = useState<ReaderSelection | null>(null);
  const [active, setActive] = useState<{ id: string; rect: DOMRect; editNote: boolean } | null>(
    null,
  );
  const [outlineDrawer, setOutlineDrawer] = useState(false);
  const [notebookOpen, setNotebookOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [displayOpen, setDisplayOpen] = useState(false);
  const [zoomed, setZoomed] = useState<{ seq: number; src: string } | null>(null);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [start] = useState(initialPosition);
  const [furthestSeq, setFurthestSeq] = useState(initialPosition?.seq ?? 0);

  const wide = useMediaQuery("(min-width: 1024px)");
  const outlineInFlow = wide && settings.outlineOpen;

  // `meta` covers the whole document; `blocks` is the loaded text window.
  const meta = outline.blocks;
  const index = useMemo(() => buildIndex(meta), [meta]);
  const breaks = useMemo(() => pageBreaks(meta), [meta]);
  const paged = usePagedBlocks(
    documentId,
    outline.pageCount,
    (start ? meta[start.seq]?.pageStart : undefined) ?? 1,
  );
  const blocks = paged.blocks;
  /** A jump waiting for its text to load (see `finishPendingJump`). */
  const pendingJump = useRef<{ position: TextPosition; flashLength?: number } | null>(null);
  const title = documentTitle(outline);
  const mutations = useReaderAnnotations(documentId);

  const chrome = useIdleChrome(
    displayOpen ||
      controlsOpen ||
      searchOpen ||
      notebookOpen ||
      outlineDrawer ||
      Boolean(selection) ||
      Boolean(active),
  );

  useReadingSession({ documentId, blocks: meta, location, jumpedRef });

  useEffect(
    function applyThemeToPage() {
      // On <html> so portaled popovers and sheets get the theme too.
      const root = document.documentElement;
      root.dataset.theme = settings.theme;
      return () => {
        delete root.dataset.theme;
      };
    },
    [settings.theme],
  );

  // Saved when the position settles (not when other parts of `location` change).
  const positionSeq = location?.position.seq;
  const positionOffset = location?.position.offset;
  useEffect(
    function saveReadingPositionAfterAPause() {
      if (positionSeq === undefined || positionOffset === undefined) return;
      const timer = window.setTimeout(() => {
        void saveProgress(documentId, { seq: positionSeq, offset: positionOffset }).catch(() => {
          // Progress is best-effort; the next page turn retries.
        });
      }, PROGRESS_SAVE_DELAY);
      return () => clearTimeout(timer);
    },
    [documentId, positionSeq, positionOffset],
  );

  // The furthest point reached only grows; caught up while rendering.
  if (positionSeq !== undefined && positionSeq > furthestSeq) setFurthestSeq(positionSeq);

  const onHighlightClick = useCallback((id: string, rect: DOMRect) => {
    setSelection(null);
    setActive({ id, rect, editNote: false });
  }, []);

  // --- derived reading position ----------------------------------------------------

  const seq = location?.position.seq ?? start?.seq ?? 0;
  const wordsRead = location ? wordsAt(index, meta, location.position) : 0;
  const total = Math.max(1, index.totalWords);
  const fraction = location ? Math.min(1, wordsRead / total) : 0;
  const span = sectionSpan(index, seq);
  const sectionFraction =
    span.end > span.start ? (wordsRead - span.start) / (span.end - span.start) : 0;
  const page = meta[seq]?.pageStart;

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
    if (bookmarksHere.length > 0) mutations.removeBookmarks.mutate(bookmarksHere.map((b) => b.id));
    else mutations.addBookmark.mutate(firstStartingSeq);
  }

  /**
   * Go to a position. Text outside the loaded window is fetched first; the
   * jump then finishes once it has rendered (see `finishPendingJump`).
   */
  function jump(position: TextPosition, flashLength?: number) {
    jumpedRef.current = true;
    setOutlineDrawer(false);
    if (!wide) setNotebookOpen(false);
    if (blocks.some((b) => b.seq === position.seq)) {
      readerRef.current?.goTo(position);
      if (flashLength) flashRange(position, flashLength);
      return;
    }
    pendingJump.current = { position, flashLength };
    void paged.ensurePage(meta[position.seq]?.pageStart ?? 1);
  }

  // Once newly loaded text has rendered (the engine's layout effect runs
  // first), finish the jump that was waiting for it.
  const finishPendingJump = useEffectEvent((loaded: typeof blocks) => {
    const pending = pendingJump.current;
    if (!pending || !loaded.some((b) => b.seq === pending.position.seq)) return;
    pendingJump.current = null;
    jumpedRef.current = true;
    readerRef.current?.goTo(pending.position);
    if (pending.flashLength) flashRange(pending.position, pending.flashLength);
  });
  useEffect(
    function finishPendingJumpWhenTextLoads() {
      finishPendingJump(blocks);
    },
    [blocks],
  );

  const { onReadingPage } = paged;
  useEffect(
    function prefetchNearbyPages() {
      if (page) onReadingPage(page);
    },
    [page, onReadingPage],
  );

  function flashSearchResult(position: TextPosition, length: number) {
    setSearchOpen(false);
    jump(position, length);
  }

  /** Briefly highlight a found phrase (CSS Custom Highlight API, no DOM changes). */
  function flashRange(position: TextPosition, length: number) {
    if (!("highlights" in CSS)) return;
    window.setTimeout(() => {
      const range = readerRef.current?.rangeOf(position, length);
      if (!range) return;
      CSS.highlights.set("search", new Highlight(range));
      window.setTimeout(() => CSS.highlights.delete("search"), 2400);
    }, 80);
  }

  /** `[` / `]`: start of this section (or the previous one), or the next one. */
  function jumpSection(direction: -1 | 1) {
    const entries = index.outline;
    if (entries.length === 0) return;
    let target;
    if (direction === 1) {
      target = entries.find((entry) => entry.seq > seq);
    } else {
      const current = sectionAt(index, seq);
      const atStart = !current || (seq === current.seq && (location?.position.offset ?? 0) === 0);
      target = atStart
        ? [...entries].reverse().find((entry) => entry.seq < (current?.seq ?? seq))
        : current;
    }
    if (target) jump({ seq: target.seq, offset: 0 });
  }

  function stepFontSize(step: 1 | -1) {
    const i = FONT_SIZES.indexOf(settings.fontSize);
    const next = FONT_SIZES[Math.min(FONT_SIZES.length - 1, Math.max(0, i + step))];
    if (next) updateSettings({ fontSize: next });
  }

  const themeLabel = THEMES.find((t) => t.value === settings.theme)?.label ?? "";
  const commands: ReaderCommand[] = [
    {
      id: "next-page",
      group: "Reading",
      label: "Next page",
      keys: ["→", "J", "Space"],
      match: ["j"],
      engineKeys: ["ArrowRight", "PageDown", "Space"],
      keepOpen: true,
      run: () => readerRef.current?.next(),
    },
    {
      id: "prev-page",
      group: "Reading",
      label: "Previous page",
      keys: ["←", "K", "⇧ Space"],
      match: ["k"],
      engineKeys: ["ArrowLeft", "PageUp", "Shift+Space"],
      keepOpen: true,
      run: () => readerRef.current?.prev(),
    },
    {
      id: "next-section",
      group: "Reading",
      label: "Next section",
      keys: ["]"],
      match: ["]"],
      keepOpen: true,
      run: () => jumpSection(1),
    },
    {
      id: "prev-section",
      group: "Reading",
      label: "Previous section",
      keys: ["["],
      match: ["["],
      keepOpen: true,
      run: () => jumpSection(-1),
    },
    {
      id: "start",
      group: "Reading",
      label: "Beginning of the book",
      keys: ["Home"],
      engineKeys: ["Home"],
      run: () => jump({ seq: 0, offset: 0 }),
    },
    {
      id: "end",
      group: "Reading",
      label: "End of the book",
      keys: ["End"],
      engineKeys: ["End"],
      run: () => jump({ seq: Math.max(0, meta.length - 1), offset: 0 }),
    },
    {
      id: "search",
      group: "Tools",
      label: "Search in this document",
      keys: ["/", "⌘ F"],
      match: ["/"],
      modifierMatch: ["f"],
      run: () => setSearchOpen(true),
    },
    {
      id: "outline",
      group: "Tools",
      label: outlineInFlow || outlineDrawer ? "Hide outline" : "Show outline",
      keys: ["O"],
      match: ["o"],
      run: () =>
        wide ? updateSettings({ outlineOpen: !settings.outlineOpen }) : setOutlineDrawer((v) => !v),
    },
    {
      id: "notebook",
      group: "Tools",
      label: notebookOpen ? "Close notebook" : "Open notebook",
      keys: ["N"],
      match: ["n"],
      run: () => setNotebookOpen((v) => !v),
    },
    {
      id: "bookmark",
      group: "Tools",
      label: bookmarksHere.length > 0 ? "Remove bookmark" : "Bookmark this page",
      keys: ["B"],
      match: ["b"],
      keepOpen: true,
      run: toggleBookmark,
    },
    {
      id: "toolbars",
      group: "Tools",
      label: "Show or hide toolbars",
      keys: ["H"],
      match: ["h"],
      run: chrome.toggle,
    },
    {
      id: "fullscreen",
      group: "Tools",
      label: "Full screen",
      keys: ["F"],
      match: ["f"],
      keepOpen: true,
      run: () => {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen?.().catch(() => {});
      },
    },
    {
      id: "bigger",
      group: "Display",
      label: `Larger text (${settings.fontSize}px)`,
      keys: ["+"],
      match: ["+", "="],
      keepOpen: true,
      run: () => stepFontSize(1),
    },
    {
      id: "smaller",
      group: "Display",
      label: "Smaller text",
      keys: ["−"],
      match: ["-"],
      keepOpen: true,
      run: () => stepFontSize(-1),
    },
    {
      id: "theme",
      group: "Display",
      label: `Next theme (${themeLabel})`,
      keys: ["T"],
      match: ["t"],
      keepOpen: true,
      run: () => {
        const i = THEMES.findIndex((t) => t.value === settings.theme);
        updateSettings({ theme: THEMES[(i + 1) % THEMES.length]!.value });
      },
    },
    {
      id: "mode",
      group: "Display",
      label: settings.mode === "paged" ? "Switch to scrolling" : "Switch to pages",
      keys: ["M"],
      match: ["m"],
      keepOpen: true,
      run: () => updateSettings({ mode: settings.mode === "paged" ? "scroll" : "paged" }),
    },
    {
      id: "controls",
      group: "Help",
      label: "Show these controls",
      keys: ["?"],
      match: ["?"],
      run: () => setControlsOpen((v) => !v),
    },
    {
      id: "escape",
      group: "Help",
      label: "Close a panel, or hide toolbars",
      keys: ["Esc"],
      match: ["Escape"],
      run: () => {
        if (controlsOpen) setControlsOpen(false);
        else if (notebookOpen) setNotebookOpen(false);
        else if (outlineDrawer) setOutlineDrawer(false);
        else chrome.hide();
      },
    },
  ];

  // The latest commands, for the key listener, without re-subscribing every render.
  const currentCommands = useEffectEvent(() => commands);
  const [flashId, setFlashId] = useState<string | null>(null);

  const shortcutsEnabled = !searchOpen && !displayOpen && !zoomed && !active;
  useEffect(
    function listenForReaderShortcuts() {
      if (!shortcutsEnabled) return;
      let flashTimer = 0;
      const onKey = (e: KeyboardEvent) => {
        if (isTyping(e.target)) return;
        const list = currentCommands();
        // Light up the row even for page turns the engine already handled.
        const flash = commandToFlash(list, e);
        if (flash) {
          setFlashId(flash.id);
          window.clearTimeout(flashTimer);
          flashTimer = window.setTimeout(() => setFlashId(null), 700);
        }
        const command = commandForKey(list, e);
        if (!command || e.defaultPrevented) return;
        e.preventDefault();
        command.run();
        dismissShortcutHint();
      };
      window.addEventListener("keydown", onKey);
      return () => {
        window.removeEventListener("keydown", onKey);
        window.clearTimeout(flashTimer);
      };
    },
    [shortcutsEnabled],
  );

  const activeHighlight = active
    ? annotations.highlights.find((h) => h.id === active.id)
    : undefined;
  const noteCount = annotations.highlights.length;

  const outlinePane = (
    <OutlinePane
      title={title}
      index={index}
      blocks={meta}
      bookmarks={annotations.bookmarks}
      currentSeq={seq}
      furthestSeq={furthestSeq}
      progress={fraction}
      onJump={(s) => jump({ seq: s, offset: 0 })}
      onDeleteBookmark={(id) => mutations.removeBookmarks.mutate([id])}
      onClose={wide ? () => updateSettings({ outlineOpen: false }) : () => setOutlineDrawer(false)}
    />
  );

  return (
    <div
      className="fixed inset-0 flex bg-page text-fg"
      style={
        {
          "--reader-font-size": `${settings.fontSize}px`,
          "--reader-line-height": LINE_HEIGHT[settings.spacing],
          "--reader-measure": MEASURE[settings.width],
          "--reader-pad": "clamp(16px, 6vw, 48px)",
          "--reader-family": typefaceFamily(settings.typeface),
        } as React.CSSProperties
      }
    >
      <SectionProgressBar value={sectionFraction} />

      <ReaderHeader
        title={title}
        trail={trail(index, seq)}
        visible={chrome.visible}
        outlineOpen={outlineInFlow || outlineDrawer}
        notebookOpen={notebookOpen}
        noteCount={noteCount}
        bookmarked={bookmarksHere.length > 0}
        bookmarkBusy={mutations.addBookmark.isPending || mutations.removeBookmarks.isPending}
        onToggleBookmark={toggleBookmark}
        controlsOpen={controlsOpen}
        onToggleControls={() => setControlsOpen((v) => !v)}
        onToggleOutline={() =>
          wide ? updateSettings({ outlineOpen: !settings.outlineOpen }) : setOutlineDrawer(true)
        }
        onOpenSearch={() => setSearchOpen(true)}
        onToggleNotebook={() => setNotebookOpen((v) => !v)}
        displaySettings={
          <DisplaySettings
            settings={settings}
            onChange={updateSettings}
            onOpenChange={setDisplayOpen}
          />
        }
        hoverProps={chrome.hoverProps}
      />

      {outlineInFlow ? (
        <aside
          aria-label="Outline"
          // Only the outline makes room for the header; it slides up when the
          // header hides. (Resizing it doesn't touch the text column.)
          className={cn(
            "relative z-10 w-72 shrink-0 border-r border-border bg-page transition-[padding] duration-300 ease-standard",
            chrome.visible ? "pt-14" : "pt-2",
          )}
        >
          {outlinePane}
        </aside>
      ) : null}

      {/* The text always gets the full height; the header and tray float over
          it when shown. Reserving space for them would re-paginate the book
          every time they appear or hide. */}
      <main className="relative min-w-0 flex-1">
        {bookmarksHere.length > 0 ? (
          <span
            aria-hidden="true"
            className="absolute top-0 right-[max(1rem,calc(50%-22em))] z-10 h-7 w-[18px] bg-accent [clip-path:polygon(0_0,100%_0,100%_100%,50%_75%,0_100%)]"
          />
        ) : null}
        {meta.length === 0 ? (
          <p className="mx-auto mt-24 max-w-md px-6 text-center text-fg-secondary">
            No readable text was found in this PDF. It may be a scanned document.
          </p>
        ) : !paged.firstWindowReady ? (
          // The engine mounts once the first window is here (it opens at `start`).
          <p
            role={paged.error ? "alert" : "status"}
            className="mx-auto mt-24 flex max-w-md items-center justify-center gap-3 px-6 text-fg-secondary"
          >
            {paged.error ? (
              paged.error.message
            ) : (
              <>
                <Spinner label="Loading pages" /> Loading pages…
              </>
            )}
          </p>
        ) : (
          <ReaderView
            ref={readerRef}
            blocks={blocks}
            pageBreaks={breaks}
            figureSrc={(s) => figureUrl(documentId, s)}
            highlights={annotations.highlights}
            settings={settings}
            initialPosition={start}
            keyboardEnabled={!displayOpen && !searchOpen && !zoomed}
            onLocationChange={setLocation}
            onSelectionChange={setSelection}
            onHighlightClick={onHighlightClick}
            onFigureClick={(s, src) => setZoomed({ seq: s, src })}
            onCenterTap={chrome.toggle}
          />
        )}
      </main>

      <ReaderTray
        visible={chrome.visible}
        location={
          location ? `${page ?? "–"} of ${outline.pageCount} · ${Math.round(fraction * 100)}%` : " "
        }
        showPageButtons={settings.mode === "paged"}
        onPrev={() => readerRef.current?.prev()}
        onNext={() => readerRef.current?.next()}
        hoverProps={chrome.hoverProps}
      />

      <ControlPanel
        open={controlsOpen}
        onOpenChange={setControlsOpen}
        commands={commands}
        flashId={flashId}
      />

      <ShortcutHint onOpenControls={() => setControlsOpen(true)} />

      {!wide ? (
        <Sheet
          open={outlineDrawer}
          onOpenChange={setOutlineDrawer}
          side="left"
          title="Outline"
          // The outline pane has its own title and close button.
          headless
        >
          {outlinePane}
        </Sheet>
      ) : null}

      <SearchPanel
        open={searchOpen}
        onOpenChange={setSearchOpen}
        documentId={documentId}
        index={index}
        onResult={flashSearchResult}
      />

      <NotebookDrawer
        open={notebookOpen}
        onOpenChange={setNotebookOpen}
        title={title}
        blocks={meta}
        index={index}
        annotations={annotations}
        busy={mutations.editHighlight.isPending}
        onJump={jump}
        onSaveNote={(id, note) => mutations.editHighlight.mutateAsync({ id, note })}
        onDeleteHighlight={(id) => mutations.removeHighlight.mutate(id)}
        onDeleteBookmark={(id) => mutations.removeBookmarks.mutate([id])}
      />

      {zoomed ? (
        <FigureLightbox
          src={zoomed.src}
          caption={captionFor(blocks, zoomed.seq)}
          onClose={() => setZoomed(null)}
        />
      ) : null}

      {selection && !active ? (
        <SelectionMenu
          rect={selection.rect}
          text={selection.text}
          busy={mutations.addHighlight.isPending}
          onHighlight={(color) =>
            mutations.addHighlight.mutate(
              { selection, color },
              {
                onSuccess: () => {
                  document.getSelection()?.removeAllRanges();
                  setSelection(null);
                },
              },
            )
          }
          onNote={() =>
            mutations.addHighlight.mutate(
              { selection, color: "yellow" },
              {
                onSuccess: (highlight) => {
                  document.getSelection()?.removeAllRanges();
                  setSelection(null);
                  setActive({ id: highlight.id, rect: selection.rect, editNote: true });
                },
              },
            )
          }
        />
      ) : null}

      {active && activeHighlight ? (
        <HighlightPopover
          key={active.id}
          rect={active.rect}
          highlight={activeHighlight}
          editNote={active.editNote}
          busy={mutations.editHighlight.isPending || mutations.removeHighlight.isPending}
          onColor={(color) => mutations.editHighlight.mutate({ id: active.id, color })}
          onSaveNote={(note) =>
            mutations.editHighlight.mutate(
              { id: active.id, note: note.trim() || null },
              { onSuccess: () => setActive(null) },
            )
          }
          onDelete={() =>
            mutations.removeHighlight.mutate(active.id, { onSuccess: () => setActive(null) })
          }
          onClose={() => setActive(null)}
        />
      ) : null}

      {mutations.error ? (
        <div
          role="alert"
          className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full bg-inverse py-2 pr-2 pl-4 text-sm text-fg-inverse shadow-popover"
        >
          {mutations.error.message}
          <Button size="sm" onClick={mutations.resetErrors}>
            Dismiss
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** The caption right after (or before) a figure block, if any. */
function captionFor(blocks: ReadingBlock[], seq: number): string | undefined {
  const i = blocks.findIndex((b) => b.seq === seq);
  const near = [blocks[i + 1], blocks[i - 1]];
  return near.find((b) => b?.kind === "caption")?.text;
}

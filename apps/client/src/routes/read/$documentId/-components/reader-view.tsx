import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Highlight, HighlightColor, ReadingBlock, TextPosition } from "@/lib/api";
import type { ReaderSettings } from "./reader-settings";
import { lowerBound, positionOf, rangeAt, rectAt } from "./text-position";

/** Where the reader is: first visible character, last visible block, progress. */
export type ReaderLocation = {
  position: TextPosition;
  endSeq: number;
  page: number;
  pageCount: number;
  /** 0–1 through the book. */
  fraction: number;
};

export type ReaderSelection = {
  start: TextPosition;
  end: TextPosition;
  text: string;
  /** Where to show the selection menu (viewport coordinates). */
  rect: DOMRect;
};

export type ReaderHandle = {
  goTo: (position: TextPosition) => void;
  /** Jump to a fraction (0–1) of the book's pages / scroll height. */
  goToFraction: (fraction: number) => void;
  next: () => void;
  prev: () => void;
  /** A DOM range over `length` characters at a position (for search flashes). */
  rangeOf: (position: TextPosition, length: number) => Range | null;
};

// Top and bottom page margin, and where a jump lands in scroll mode. Clears
// the floating header (56px) and tray, so no line is ever hidden under them.
const VERTICAL_MARGIN = 64;
/** Side padding of a page, px (also the max in CSS `--reader-pad`). */
const MAX_PAGE_PAD = 48;
/** Room needed beside the text column to show notes in the margin. */
const MARGIN_NOTE_ROOM = 240;

type ReaderViewProps = {
  ref: React.Ref<ReaderHandle>;
  blocks: ReadingBlock[];
  /** Headings that open a new page in paged mode (chapters and their main sections). */
  pageBreaks: Set<number>;
  /** Image URL for a figure block. */
  figureSrc: (seq: number) => string;
  highlights: Highlight[];
  settings: ReaderSettings;
  initialPosition: TextPosition | null;
  /** Off while a dialog or text field has focus. */
  keyboardEnabled: boolean;
  onLocationChange: (location: ReaderLocation) => void;
  onSelectionChange: (selection: ReaderSelection | null) => void;
  onHighlightClick: (id: string, rect: DOMRect) => void;
  /** A figure was tapped (to open it full-screen). */
  onFigureClick: (seq: number, src: string) => void;
  /** A tap in the middle of the page (show/hide the reader chrome). */
  onCenterTap: () => void;
};

export default function ReaderView({
  ref,
  blocks,
  pageBreaks,
  figureSrc,
  highlights,
  settings,
  initialPosition,
  keyboardEnabled,
  onLocationChange,
  onSelectionChange,
  onHighlightClick,
  onFigureClick,
  onCenterTap,
}: ReaderViewProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const paged = settings.mode === "paged";
  // A note opened inline under its paragraph (when there's no margin room).
  const [expandedNote, setExpandedNote] = useState<string | null>(null);
  const [marginRoom, setMarginRoom] = useState(false);
  const [marginCards, setMarginCards] = useState<MarginCard[]>([]);
  /** Half the page width (paged mode), to place margin notes beside the centered page. */
  const [pageHalf, setPageHalf] = useState(0);

  // The text position to keep on screen across re-layouts (font, size, mode).
  const anchorRef = useRef<TextPosition | null>(initialPosition);
  const [pages, setPages] = useState({ page: 0, count: 1, stride: 1, animate: false });
  const callbacks = useLatest({
    onLocationChange,
    onSelectionChange,
    onHighlightClick,
    onFigureClick,
    onCenterTap,
  });

  // Notes are numbered in reading order.
  const noteNumbers = useMemo(() => {
    const noted = highlights
      .filter((h) => h.note)
      .sort((a, b) => a.startSeq - b.startSeq || a.startOffset - b.startOffset);
    return new Map(noted.map((h, i) => [h.id, i + 1]));
  }, [highlights]);
  const highlightById = useMemo(() => new Map(highlights.map((h) => [h.id, h])), [highlights]);

  // Only a window of the text may be loaded: block index ≠ seq.
  const lastSeq = blocks[blocks.length - 1]?.seq ?? 0;

  const segments = useMemo(
    () => segmentsBySeq(blocks, highlights, noteNumbers),
    [blocks, highlights, noteNumbers],
  );

  // First paragraph after each chapter heading gets a drop cap.
  const dropCaps = useMemo(() => {
    const seqs = new Set<number>();
    if (!settings.dropCap) return seqs;
    // Chapters are the document's top heading level (papers often have no H1).
    const top = Math.min(3, ...blocks.filter((b) => b.kind === "heading").map((b) => b.level ?? 3));
    let armed = false;
    for (const b of blocks) {
      if (b.kind === "heading" && (b.level ?? 3) <= top) armed = true;
      else if (armed && b.kind === "paragraph" && b.text.length > 80) {
        seqs.add(b.seq);
        armed = false;
      } else if (armed && b.kind !== "caption" && b.kind !== "figure") armed = false;
    }
    return seqs;
  }, [blocks, settings.dropCap]);

  const expandedEndSeq = expandedNote ? highlightById.get(expandedNote)?.endSeq : undefined;

  // --- geometry helpers -----------------------------------------------------

  const blockElements = useCallback(
    () => [...(contentRef.current?.querySelectorAll<HTMLElement>("[data-seq]") ?? [])],
    [],
  );

  /** Page index of a rect in paged mode. */
  const pageOfRect = useCallback((rect: DOMRect, stride: number) => {
    const contentLeft = contentRef.current!.getBoundingClientRect().left;
    return Math.max(0, Math.floor((rect.left - contentLeft + 1) / stride));
  }, []);

  const pageOfPosition = useCallback(
    (position: TextPosition, stride: number) => {
      const rect = rectAt(contentRef.current!, position);
      return rect ? pageOfRect(rect, stride) : 0;
    },
    [pageOfRect],
  );

  /** First character shown on a page (paged mode). */
  const firstPositionOnPage = useCallback(
    (page: number, stride: number): TextPosition | null => {
      const content = contentRef.current;
      const els = blockElements();
      if (!content || els.length === 0) return null;
      const lastRect = (el: HTMLElement) => {
        const rects = el.getClientRects();
        return rects[rects.length - 1] ?? el.getBoundingClientRect();
      };
      const i = lowerBound(0, els.length - 1, (k) => pageOfRect(lastRect(els[k]!), stride) >= page);
      if (i >= els.length) return null;
      const el = els[i]!;
      const seq = Number(el.dataset.seq);
      if (pageOfRect(el.getClientRects()[0] ?? el.getBoundingClientRect(), stride) >= page) {
        return { seq, offset: 0 };
      }
      const length = el.textContent?.length ?? 0;
      const offset = lowerBound(
        0,
        length - 1,
        (o) => pageOfPosition({ seq, offset: o }, stride) >= page,
      );
      return { seq, offset: Math.min(offset, length) };
    },
    [blockElements, pageOfRect, pageOfPosition],
  );

  /** First character at or below a viewport y coordinate (scroll mode). */
  const firstPositionBelow = useCallback(
    (y: number): TextPosition | null => {
      const content = contentRef.current;
      const els = blockElements();
      if (!content || els.length === 0) return null;
      const i = lowerBound(0, els.length - 1, (k) => els[k]!.getBoundingClientRect().bottom > y);
      if (i >= els.length) return null;
      const el = els[i]!;
      const seq = Number(el.dataset.seq);
      if (el.getBoundingClientRect().top >= y) return { seq, offset: 0 };
      const length = el.textContent?.length ?? 0;
      const offset = lowerBound(
        0,
        length - 1,
        (o) => (rectAt(content, { seq, offset: o })?.bottom ?? 0) > y,
      );
      return { seq, offset: Math.min(offset, length) };
    },
    [blockElements],
  );

  // --- layout -----------------------------------------------------------------

  const reportScrollLocation = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const box = viewport.getBoundingClientRect();
    const first = firstPositionBelow(box.top + 1);
    if (!first) return;
    const after = firstPositionBelow(box.bottom - 1);
    const scrollable = viewport.scrollHeight - viewport.clientHeight;
    callbacks.current.onLocationChange({
      position: first,
      endSeq: after ? Math.max(first.seq, after.seq) : lastSeq,
      page: Math.round(viewport.scrollTop / Math.max(1, viewport.clientHeight)),
      pageCount: Math.max(1, Math.ceil(viewport.scrollHeight / Math.max(1, viewport.clientHeight))),
      fraction: scrollable > 0 ? viewport.scrollTop / scrollable : 1,
    });
    return first;
  }, [firstPositionBelow, lastSeq, callbacks]);

  /** Size columns to the viewport, count pages, and return to the anchor. */
  const relayout = useCallback(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;

    if (!paged) {
      content.removeAttribute("style");
      setMarginRoom((viewport.clientWidth - content.offsetWidth) / 2 >= MARGIN_NOTE_ROOM);
      const anchor = anchorRef.current;
      const rect = anchor ? rectAt(content, anchor) : null;
      if (rect) {
        viewport.scrollTop += rect.top - viewport.getBoundingClientRect().top - VERTICAL_MARGIN;
      }
      reportScrollLocation();
      return;
    }

    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    const margin = Math.round(Math.min(MAX_PAGE_PAD, Math.max(16, width * 0.06)));
    const frame = frameRef.current;
    setMarginRoom(frame ? (frame.clientWidth - width) / 2 >= MARGIN_NOTE_ROOM : false);
    setPageHalf(width / 2);
    const columnWidth = width - 2 * margin;
    Object.assign(content.style, {
      width: `${columnWidth}px`,
      height: `${height - 2 * VERTICAL_MARGIN}px`,
      marginLeft: `${margin}px`,
      marginTop: `${VERTICAL_MARGIN}px`,
      columnWidth: `${columnWidth}px`,
      columnGap: `${2 * margin}px`,
    });
    // Figures are capped to one page so they never split across columns.
    content.style.setProperty("--page-height", `${height - 2 * VERTICAL_MARGIN}px`);

    const count = Math.max(1, Math.round((content.scrollWidth + 2 * margin) / width));
    const anchor = anchorRef.current;
    const page = anchor ? Math.min(count - 1, pageOfPosition(anchor, width)) : 0;
    setPages({ page, count, stride: width, animate: false });
  }, [paged, pageOfPosition, reportScrollLocation]);

  // Everything that changes how text flows must re-run the layout.
  useLayoutEffect(
    function layOutForSettings() {
      relayout();
    },
    [
      relayout,
      blocks,
      settings.fontSize,
      settings.typeface,
      settings.spacing,
      settings.width,
      dropCaps,
      pageBreaks,
      noteNumbers,
      expandedNote,
    ],
  );

  useEffect(
    function relayoutOnResize() {
      const viewport = viewportRef.current;
      if (!viewport) return;
      let frame = 0;
      const observer = new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(relayout);
      });
      observer.observe(viewport);
      if (frameRef.current) observer.observe(frameRef.current);
      // Web fonts (e.g. a newly picked typeface) can finish loading after
      // the first layout.
      const onFontsLoaded = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(relayout);
      };
      void document.fonts?.ready.then(onFontsLoaded);
      document.fonts?.addEventListener("loadingdone", onFontsLoaded);
      return () => {
        cancelAnimationFrame(frame);
        observer.disconnect();
        document.fonts?.removeEventListener("loadingdone", onFontsLoaded);
      };
    },
    [relayout],
  );

  // --- location reporting ------------------------------------------------------

  const userNavigated = useRef(false);

  useEffect(
    function reportPagedLocation() {
      if (!paged) return;
      const first = firstPositionOnPage(pages.page, pages.stride);
      if (!first) return;
      if (userNavigated.current) {
        anchorRef.current = first;
        userNavigated.current = false;
      }
      const next =
        pages.page + 1 < pages.count ? firstPositionOnPage(pages.page + 1, pages.stride) : null;
      const endSeq = next ? (next.offset === 0 ? next.seq - 1 : next.seq) : lastSeq;
      callbacks.current.onLocationChange({
        position: first,
        endSeq: Math.max(first.seq, endSeq),
        page: pages.page,
        pageCount: pages.count,
        fraction: pages.count > 1 ? pages.page / (pages.count - 1) : 1,
      });
    },
    [paged, pages, firstPositionOnPage, lastSeq, callbacks],
  );

  useEffect(
    function trackScrollPosition() {
      const viewport = viewportRef.current;
      if (paged || !viewport) return;
      let timer = 0;
      const onScroll = () => {
        clearTimeout(timer);
        timer = window.setTimeout(() => {
          const first = reportScrollLocation();
          if (first) anchorRef.current = first;
        }, 120);
      };
      viewport.addEventListener("scroll", onScroll, { passive: true });
      return () => {
        clearTimeout(timer);
        viewport.removeEventListener("scroll", onScroll);
      };
    },
    [paged, reportScrollLocation],
  );

  // --- navigation ----------------------------------------------------------------

  const turn = useCallback(
    (delta: number) => {
      if (paged) {
        userNavigated.current = true;
        setPages((p) => ({
          ...p,
          page: Math.max(0, Math.min(p.count - 1, p.page + delta)),
          animate: true,
        }));
      } else {
        const viewport = viewportRef.current;
        viewport?.scrollBy({ top: delta * viewport.clientHeight * 0.9, behavior: "smooth" });
      }
    },
    [paged],
  );

  const goTo = useCallback(
    (position: TextPosition) => {
      anchorRef.current = position;
      const viewport = viewportRef.current;
      const content = contentRef.current;
      if (!viewport || !content) return;
      if (paged) {
        setPages((p) => ({
          ...p,
          page: Math.min(p.count - 1, pageOfPosition(position, p.stride)),
          animate: false,
        }));
      } else {
        const rect = rectAt(content, position);
        if (rect)
          viewport.scrollTop += rect.top - viewport.getBoundingClientRect().top - VERTICAL_MARGIN;
      }
    },
    [paged, pageOfPosition],
  );

  const goToFraction = useCallback(
    (fraction: number) => {
      const f = Math.min(1, Math.max(0, fraction));
      const viewport = viewportRef.current;
      if (!viewport) return;
      if (paged) {
        userNavigated.current = true;
        setPages((p) => ({ ...p, page: Math.round(f * (p.count - 1)), animate: false }));
      } else {
        viewport.scrollTop = f * (viewport.scrollHeight - viewport.clientHeight);
      }
    },
    [paged],
  );

  useImperativeHandle(
    ref,
    () => ({
      goTo,
      goToFraction,
      next: () => turn(1),
      prev: () => turn(-1),
      rangeOf: (position, length) =>
        contentRef.current ? rangeAt(contentRef.current, position, length) : null,
    }),
    [goTo, goToFraction, turn],
  );

  // --- notes in the margin ----------------------------------------------------------

  useLayoutEffect(
    function placeMarginNotes() {
      const content = contentRef.current;
      const frame = frameRef.current;
      if (!marginRoom || !content || !frame) {
        setMarginCards([]);
        return;
      }
      const refs = [...content.querySelectorAll<HTMLElement>(".note-ref[data-note-id]")];
      const cards: MarginCard[] = [];
      if (paged) {
        const frameTop = frame.getBoundingClientRect().top;
        for (const el of refs) {
          const r = el.getBoundingClientRect();
          // Only markers on the visible page (measured against the content's
          // own origin, so an in-flight page-turn animation doesn't matter).
          if (pageOfRect(r, pages.stride) !== pages.page) continue;
          cards.push({ id: el.dataset.noteId!, top: r.top - frameTop });
        }
      } else {
        const contentTop = content.getBoundingClientRect().top;
        for (const el of refs) {
          cards.push({ id: el.dataset.noteId!, top: el.getBoundingClientRect().top - contentTop });
        }
      }
      cards.sort((a, b) => a.top - b.top);
      setMarginCards(cards);
    },
    [marginRoom, paged, pages, pageOfRect, noteNumbers, highlights, settings],
  );

  function onNoteRefClick(id: string, el: HTMLElement) {
    if (marginRoom) {
      callbacks.current.onHighlightClick(id, el.getBoundingClientRect());
      return;
    }
    setExpandedNote((current) => (current === id ? null : id));
  }

  useEffect(
    function turnPagesWithKeyboard() {
      if (!keyboardEnabled) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
        const forward =
          ["ArrowRight", "PageDown"].includes(e.key) || (e.key === " " && !e.shiftKey);
        const back = ["ArrowLeft", "PageUp"].includes(e.key) || (e.key === " " && e.shiftKey);
        if (!paged && (e.key === " " || e.key.startsWith("Page"))) return; // native scrolling
        if (forward || back) {
          e.preventDefault();
          turn(forward ? 1 : -1);
        } else if (paged && (e.key === "Home" || e.key === "End")) {
          e.preventDefault();
          userNavigated.current = true;
          setPages((p) => ({ ...p, page: e.key === "Home" ? 0 : p.count - 1, animate: false }));
        }
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    },
    [keyboardEnabled, paged, turn],
  );

  // --- pointer: page-turn zones, swipes, highlight clicks, selection -----------------

  const pointer = useRef<{ x: number; y: number; type: string; hadSelection: boolean } | null>(
    null,
  );

  function onPointerDown(e: React.PointerEvent) {
    const selection = document.getSelection();
    pointer.current = {
      x: e.clientX,
      y: e.clientY,
      type: e.pointerType,
      hadSelection: Boolean(selection && !selection.isCollapsed),
    };
  }

  function onPointerUp(e: React.PointerEvent) {
    const start = pointer.current;
    if (start && start.type === "touch" && paged) {
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
        turn(dx < 0 ? 1 : -1);
        pointer.current = null;
        return;
      }
    }
    // Let the selection settle before reading it.
    window.setTimeout(reportSelection, 0);
  }

  function onClick(e: React.MouseEvent) {
    const start = pointer.current;
    pointer.current = null;
    const selection = document.getSelection();
    if (!start || start.hadSelection || (selection && !selection.isCollapsed)) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) return; // a drag, not a tap

    const figure = (e.target as Element).closest<HTMLElement>("figure[data-seq]");
    const image = figure?.querySelector("img");
    if (figure && image) {
      callbacks.current.onFigureClick(Number(figure.dataset.seq), image.currentSrc || image.src);
      return;
    }

    const noteRef = (e.target as Element).closest<HTMLElement>(".note-ref[data-note-id]");
    if (noteRef) {
      onNoteRefClick(noteRef.dataset.noteId!, noteRef);
      return;
    }

    const inlineNote = (e.target as Element).closest<HTMLElement>("[data-note-for]");
    if (inlineNote) {
      callbacks.current.onHighlightClick(
        inlineNote.dataset.noteFor!,
        inlineNote.getBoundingClientRect(),
      );
      return;
    }

    const mark = (e.target as Element).closest<HTMLElement>("mark[data-highlight-id]");
    if (mark) {
      const rect =
        [...mark.getClientRects()].find((r) => e.clientX >= r.left && e.clientX <= r.right) ??
        mark.getBoundingClientRect();
      callbacks.current.onHighlightClick(mark.dataset.highlightId!, rect);
      return;
    }
    if (!paged) {
      callbacks.current.onCenterTap();
      return;
    }
    const box = viewportRef.current!.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width;
    if (x < 0.3) turn(-1);
    else if (x > 0.7) turn(1);
    else callbacks.current.onCenterTap();
  }

  const reportSelection = useCallback(() => {
    const content = contentRef.current;
    const viewport = viewportRef.current;
    const selection = document.getSelection();
    if (
      !content ||
      !viewport ||
      !selection ||
      selection.isCollapsed ||
      selection.rangeCount === 0
    ) {
      callbacks.current.onSelectionChange(null);
      return;
    }
    const range = selection.getRangeAt(0);
    if (!content.contains(range.commonAncestorContainer)) {
      callbacks.current.onSelectionChange(null);
      return;
    }
    const start = positionOf(content, range.startContainer, range.startOffset, "start");
    let end = positionOf(content, range.endContainer, range.endOffset, "end");
    if (start && end && end.offset === 0 && end.seq > start.seq) {
      // Selection ends at the very start of a block (e.g. triple-click): stop
      // at the end of the previous one instead.
      const prev = blocks.find((b) => b.seq === end!.seq - 1);
      end = prev ? { seq: prev.seq, offset: prev.text.length } : end;
    }
    if (
      !start ||
      !end ||
      end.seq < start.seq ||
      (end.seq === start.seq && end.offset <= start.offset)
    ) {
      callbacks.current.onSelectionChange(null);
      return;
    }
    const box = viewport.getBoundingClientRect();
    const visible = [...range.getClientRects()].filter(
      (r) =>
        r.width > 0 &&
        r.right > box.left &&
        r.left < box.right &&
        r.bottom > box.top &&
        r.top < box.bottom,
    );
    callbacks.current.onSelectionChange({
      start,
      end,
      text: selection.toString(),
      rect: visible[0] ?? range.getBoundingClientRect(),
    });
  }, [blocks, callbacks]);

  useEffect(
    function clearSelectionMenuWhenSelectionCollapses() {
      const onChange = () => {
        const selection = document.getSelection();
        if (!selection || selection.isCollapsed) callbacks.current.onSelectionChange(null);
      };
      document.addEventListener("selectionchange", onChange);
      // Keyboard selection (shift+arrows) finishes on keyup.
      const onKeyUp = (e: KeyboardEvent) => {
        if (e.shiftKey) reportSelection();
      };
      document.addEventListener("keyup", onKeyUp);
      return () => {
        document.removeEventListener("selectionchange", onChange);
        document.removeEventListener("keyup", onKeyUp);
      };
    },
    [callbacks, reportSelection],
  );

  const cards = marginCards.flatMap((card) => {
    const h = highlightById.get(card.id);
    return h?.note ? [{ ...card, note: h.note, n: noteNumbers.get(card.id) ?? 0 }] : [];
  });
  const marginLayer =
    cards.length > 0 ? (
      <MarginNotes
        cards={cards}
        left={paged ? `calc(50% + ${pageHalf + 28}px)` : "calc(100% + 28px)"}
        onOpen={(id, rect) => callbacks.current.onHighlightClick(id, rect)}
      />
    ) : null;

  return (
    <div ref={frameRef} className="relative h-full">
      <div
        ref={viewportRef}
        className={`reader-viewport ${paged ? "is-paged" : "is-scroll"}`}
        tabIndex={-1}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onClick={onClick}
      >
        <div
          ref={contentRef}
          className={`reader-content ${pages.animate ? "is-animated" : ""}`}
          style={paged ? { transform: `translateX(${-pages.page * pages.stride}px)` } : undefined}
        >
          {blocks.map((block) => (
            <Fragment key={block.seq}>
              <Block
                block={block}
                segments={segments.get(block.seq)}
                figureSrc={block.figure ? figureSrc(block.seq) : undefined}
                dropCap={dropCaps.has(block.seq)}
                pageBreak={pageBreaks.has(block.seq)}
                expandedNote={expandedEndSeq === block.seq ? expandedNote : null}
              />
              {expandedNote && expandedEndSeq === block.seq ? (
                <InlineNote
                  id={expandedNote}
                  n={noteNumbers.get(expandedNote) ?? 0}
                  note={highlightById.get(expandedNote)?.note ?? ""}
                />
              ) : null}
            </Fragment>
          ))}
          {!paged ? marginLayer : null}
        </div>
      </div>
      {paged ? marginLayer : null}
    </div>
  );
}

type MarginCard = { id: string; top: number };

type MarginNotesProps = {
  cards: Array<MarginCard & { note: string; n: number }>;
  /** CSS left offset of the notes column. */
  left: string;
  onOpen: (id: string, rect: DOMRect) => void;
};

/**
 * Note cards beside the text column, each level with its marker. Cards are
 * pushed down so they never overlap.
 */
function MarginNotes({ cards, left, onOpen }: MarginNotesProps) {
  const layer = useRef<HTMLDivElement>(null);

  useLayoutEffect(
    function stackCardsWithoutOverlap() {
      const els = [...(layer.current?.children ?? [])] as HTMLElement[];
      let bottom = -Infinity;
      els.forEach((el, i) => {
        const top = Math.max(cards[i]?.top ?? 0, bottom + 8);
        el.style.top = `${top}px`;
        bottom = top + el.offsetHeight;
      });
    },
    [cards],
  );

  return (
    <div
      ref={layer}
      aria-label="Notes"
      style={{ left }}
      className="pointer-events-none absolute top-0 w-[200px] select-none"
    >
      {cards.map((card) => (
        <button
          key={card.id}
          type="button"
          onClick={(e) => onOpen(card.id, e.currentTarget.getBoundingClientRect())}
          className="pointer-events-auto absolute left-0 w-full rounded-xl border-l-2 border-accent bg-surface px-3 py-2 text-left font-sans text-xs leading-relaxed text-fg-secondary transition-colors hover:bg-surface-solid hover:text-fg"
        >
          <span className="mb-0.5 block font-medium text-accent">Note {card.n}</span>
          <span className="line-clamp-5">{card.note}</span>
        </button>
      ))}
    </div>
  );
}

type InlineNoteProps = {
  id: string;
  n: number;
  note: string;
};

/** A note opened under its paragraph. Not a `[data-seq]` block: no text position. */
function InlineNote({ id, n, note }: InlineNoteProps) {
  return (
    <aside className="inline-note" data-note-for={id} role="note">
      <b className="font-medium text-accent">Note {n} · </b>
      {note}
      <span className="ml-1 text-fg-muted underline underline-offset-2">Edit</span>
    </aside>
  );
}

type Segment = {
  text: string;
  bold: boolean;
  italic: boolean;
  code: boolean;
  highlight?: { id: string; color: HighlightColor; hasNote: boolean };
  /** Number of the note that ends with this segment (renders a marker). */
  noteN?: number;
};

type BlockProps = {
  block: ReadingBlock;
  /** Styled/highlighted pieces; undefined for plain blocks. */
  segments: Segment[] | undefined;
  figureSrc: string | undefined;
  dropCap: boolean;
  /** Starts a new page in paged mode (a chapter or main section heading). */
  pageBreak: boolean;
  /** Id of the note expanded after this block (marks its marker). */
  expandedNote: string | null;
};

/**
 * One block. Memoized: only blocks whose highlights change re-render.
 * Everything inside `[data-seq]` must be the block's text and nothing else:
 * text positions are counted over its text nodes.
 */
const Block = memo(function Block({
  block,
  segments,
  figureSrc,
  dropCap,
  pageBreak,
  expandedNote,
}: BlockProps) {
  if (block.kind === "figure" && block.figure) {
    return (
      <figure data-seq={block.seq} className="block figure">
        <img
          src={figureSrc}
          alt={`Figure from page ${block.pageStart}`}
          width={block.figure.width}
          height={block.figure.height}
          style={{ width: figureWidth(block.figure.width, block.figure.height) }}
          loading="lazy"
          decoding="async"
          crossOrigin="use-credentials"
          draggable={false}
        />
      </figure>
    );
  }

  const children = segments
    ? segments.map((segment, i) => renderSegment(segment, i, expandedNote))
    : block.text;

  if (block.kind === "heading") {
    const Tag = (["h2", "h3", "h4"] as const)[(block.level ?? 3) - 1]!;
    return (
      <Tag
        data-seq={block.seq}
        className={`block heading heading-${block.level ?? 3}${pageBreak ? " page-break" : ""}`}
      >
        {children}
      </Tag>
    );
  }
  if (block.kind === "code") {
    return (
      <pre data-seq={block.seq} className="block code">
        <code>{children}</code>
      </pre>
    );
  }
  const variant =
    block.kind === "entry" ? ` entry-${block.level ?? 1}` : dropCap ? " drop-cap" : "";
  return (
    <p data-seq={block.seq} className={`block ${block.kind}${variant}`}>
      {children}
    </p>
  );
});

/** Graphics narrower than this (in PDF points) are icons or logos: keep their size. */
const TINY_FIGURE = 120;

/** A figure takes at most this share of the page height (room for caption and text). */
const FIGURE_MAX_PAGE_SHARE = 0.75;
/** Never enlarge past this multiple of the stored pixels (beyond it, edges blur). */
const FIGURE_MAX_UPSCALE = 1.5;

/**
 * Figures are rendered at 2× PDF size (4× for small ones). Each scales with
 * the screen: as large as the column width and 75% of the page height allow
 * (keeping its aspect ratio), but no more than 1.5× its stored pixels, so it
 * grows on big screens without going soft.
 */
function figureWidth(width: number, height: number) {
  if (width / 2 < TINY_FIGURE) return `${width / 2}px`;
  const aspect = (width / Math.max(1, height)).toFixed(4);
  const maxHeight = `var(--page-height, 80vh) * ${FIGURE_MAX_PAGE_SHARE}`;
  return `min(100%, calc(${maxHeight} * ${aspect}), ${Math.round(width * FIGURE_MAX_UPSCALE)}px)`;
}

/** Styles nest inside the highlight, so the text stays one flat run of characters. */
function renderSegment(segment: Segment, i: number, expandedNote: string | null) {
  let node: React.ReactNode = segment.text;
  if (segment.code) node = <code className="inline-code">{node}</code>;
  if (segment.italic) node = <em>{node}</em>;
  if (segment.bold) node = <strong>{node}</strong>;
  if (segment.highlight) {
    const id = segment.highlight.id;
    return (
      <Fragment key={i}>
        <mark data-highlight-id={id} className={`hl hl-${segment.highlight.color}`}>
          {node}
        </mark>
        {segment.noteN ? (
          // Empty element; the number is drawn by CSS (no text node).
          <sup
            className="note-ref"
            data-note-id={id}
            data-n={segment.noteN}
            role="button"
            aria-label={`Note ${segment.noteN}`}
            aria-expanded={expandedNote === id}
          />
        ) : null}
      </Fragment>
    );
  }
  return <span key={i}>{node}</span>;
}

/**
 * Split each block's text at every inline-style and highlight boundary.
 * Where highlights overlap, the most recent one wins. Blocks with no styles
 * or highlights are left out (rendered as plain text).
 */
function segmentsBySeq(
  blocks: ReadingBlock[],
  highlights: Highlight[],
  noteNumbers: Map<string, number>,
): Map<number, Segment[]> {
  const bySeq = new Map<number, ReadingBlock>(blocks.map((b) => [b.seq, b]));
  const spans = new Map<number, Array<{ from: number; to: number; h: Highlight }>>();
  const ordered = [...highlights].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const h of ordered) {
    for (let seq = h.startSeq; seq <= h.endSeq; seq++) {
      const block = bySeq.get(seq);
      if (!block) continue;
      const from = seq === h.startSeq ? h.startOffset : 0;
      const to = seq === h.endSeq ? h.endOffset : block.text.length;
      if (to <= from) continue;
      const list = spans.get(seq) ?? [];
      list.push({ from, to, h });
      spans.set(seq, list);
    }
  }

  const result = new Map<number, Segment[]>();
  for (const block of blocks) {
    const list = spans.get(block.seq) ?? [];
    // Headings and code are styled as a whole.
    const marks = block.kind === "heading" || block.kind === "code" ? [] : block.marks;
    if (list.length === 0 && marks.length === 0) continue;

    const text = block.text;
    const cuts = [
      ...new Set([
        0,
        text.length,
        ...list.flatMap((s) => [s.from, s.to]),
        ...marks.flatMap((m) => [m.from, m.to]),
      ]),
    ]
      .filter((c) => c >= 0 && c <= text.length)
      .sort((a, b) => a - b);

    const segments: Segment[] = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      const from = cuts[i]!;
      const to = cuts[i + 1]!;
      if (to <= from) continue;
      const covers = (r: { from: number; to: number }) => r.from <= from && r.to >= to;
      const top = [...list].reverse().find(covers)?.h;
      const segment: Segment = {
        text: text.slice(from, to),
        bold: marks.some((m) => m.style === "bold" && covers(m)),
        italic: marks.some((m) => m.style === "italic" && covers(m)),
        code: marks.some((m) => m.style === "code" && covers(m)),
        highlight: top ? { id: top.id, color: top.color, hasNote: Boolean(top.note) } : undefined,
      };
      const prev = segments[segments.length - 1];
      if (
        prev &&
        prev.highlight?.id === segment.highlight?.id &&
        prev.bold === segment.bold &&
        prev.italic === segment.italic &&
        prev.code === segment.code
      ) {
        prev.text += segment.text;
      } else segments.push(segment);
    }
    // A note marker goes right after the last piece of its highlight.
    for (const { h, to } of list) {
      const n = noteNumbers.get(h.id);
      if (!n || h.endSeq !== block.seq) continue;
      let at = 0;
      let last: Segment | undefined;
      for (const segment of segments) {
        at += segment.text.length;
        if (at <= to && segment.highlight?.id === h.id) last = segment;
      }
      if (last) last.noteN = n;
    }
    result.set(block.seq, segments);
  }
  return result;
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(
    el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)),
  );
}

/** A ref that always holds the latest value (for stable event handlers). */
function useLatest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(function keepLatest() {
    ref.current = value;
  });
  return ref;
}

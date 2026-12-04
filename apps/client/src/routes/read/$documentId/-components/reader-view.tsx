import {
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
import { MARGIN_PX, type ReaderSettings } from "./reader-settings";
import { lowerBound, positionOf, rectAt } from "./text-position";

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
  next: () => void;
  prev: () => void;
};

const VERTICAL_MARGIN = 28;

type ReaderViewProps = {
  ref: React.Ref<ReaderHandle>;
  blocks: ReadingBlock[];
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
};

export default function ReaderView({
  ref,
  blocks,
  figureSrc,
  highlights,
  settings,
  initialPosition,
  keyboardEnabled,
  onLocationChange,
  onSelectionChange,
  onHighlightClick,
  onFigureClick,
}: ReaderViewProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const paged = settings.mode === "paged";

  // The text position to keep on screen across re-layouts (font, size, mode).
  const anchorRef = useRef<TextPosition | null>(initialPosition);
  const [pages, setPages] = useState({ page: 0, count: 1, stride: 1, animate: false });
  const callbacks = useLatest({
    onLocationChange,
    onSelectionChange,
    onHighlightClick,
    onFigureClick,
  });

  const segments = useMemo(() => segmentsBySeq(blocks, highlights), [blocks, highlights]);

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
      endSeq: after ? Math.max(first.seq, after.seq) : blocks.length - 1,
      page: Math.round(viewport.scrollTop / Math.max(1, viewport.clientHeight)),
      pageCount: Math.max(1, Math.ceil(viewport.scrollHeight / Math.max(1, viewport.clientHeight))),
      fraction: scrollable > 0 ? viewport.scrollTop / scrollable : 1,
    });
    return first;
  }, [firstPositionBelow, blocks.length, callbacks]);

  /** Size columns to the viewport, count pages, and return to the anchor. */
  const relayout = useCallback(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;

    if (!paged) {
      content.removeAttribute("style");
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
    const margin = Math.round(Math.min(MARGIN_PX[settings.margin], width * 0.08));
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
  }, [paged, settings.margin, pageOfPosition, reportScrollLocation]);

  useLayoutEffect(
    function layOutForSettings() {
      relayout();
    },
    [relayout, blocks, settings.fontSize, settings.font, settings.lineHeight],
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
      // Web fonts can finish loading after the first layout.
      void document.fonts?.ready.then(() => relayout());
      return () => {
        cancelAnimationFrame(frame);
        observer.disconnect();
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
      const endSeq = next ? (next.offset === 0 ? next.seq - 1 : next.seq) : blocks.length - 1;
      callbacks.current.onLocationChange({
        position: first,
        endSeq: Math.max(first.seq, endSeq),
        page: pages.page,
        pageCount: pages.count,
        fraction: pages.count > 1 ? pages.page / (pages.count - 1) : 1,
      });
    },
    [paged, pages, firstPositionOnPage, blocks.length, callbacks],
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

  useImperativeHandle(ref, () => ({ goTo, next: () => turn(1), prev: () => turn(-1) }), [
    goTo,
    turn,
  ]);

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

    const mark = (e.target as Element).closest<HTMLElement>("mark[data-highlight-id]");
    if (mark) {
      const rect =
        [...mark.getClientRects()].find((r) => e.clientX >= r.left && e.clientX <= r.right) ??
        mark.getBoundingClientRect();
      callbacks.current.onHighlightClick(mark.dataset.highlightId!, rect);
      return;
    }
    if (!paged) return;
    const box = viewportRef.current!.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width;
    if (x < 0.3) turn(-1);
    else if (x > 0.7) turn(1);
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

  return (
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
          <Block
            key={block.seq}
            block={block}
            segments={segments.get(block.seq)}
            figureSrc={block.figure ? figureSrc(block.seq) : undefined}
          />
        ))}
      </div>
    </div>
  );
}

type Segment = {
  text: string;
  bold: boolean;
  italic: boolean;
  code: boolean;
  highlight?: { id: string; color: HighlightColor; hasNote: boolean };
};

type BlockProps = {
  block: ReadingBlock;
  /** Styled/highlighted pieces; undefined for plain blocks. */
  segments: Segment[] | undefined;
  figureSrc: string | undefined;
};

/** One block. Memoized: only blocks whose highlights change re-render. */
const Block = memo(function Block({ block, segments, figureSrc }: BlockProps) {
  if (block.kind === "figure" && block.figure) {
    return (
      <figure data-seq={block.seq} className="block figure">
        <img
          src={figureSrc}
          alt={`Figure from page ${block.pageStart}`}
          width={block.figure.width}
          height={block.figure.height}
          // Images are rendered at 2× PDF size. Large figures fill the text
          // column so their labels stay legible; small ones keep their size.
          style={{ width: block.figure.width / 2 > 280 ? "100%" : `${block.figure.width / 2}px` }}
          loading="lazy"
          decoding="async"
          crossOrigin="use-credentials"
          draggable={false}
        />
      </figure>
    );
  }

  const children = segments ? segments.map(renderSegment) : block.text;

  if (block.kind === "heading") {
    const Tag = (["h2", "h3", "h4"] as const)[(block.level ?? 3) - 1]!;
    return (
      <Tag data-seq={block.seq} className={`block heading heading-${block.level ?? 3}`}>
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
  return (
    <p data-seq={block.seq} className={`block ${block.kind}`}>
      {children}
    </p>
  );
});

/** Styles nest inside the highlight, so the text stays one flat run of characters. */
function renderSegment(segment: Segment, i: number) {
  let node: React.ReactNode = segment.text;
  if (segment.code) node = <code className="inline-code">{node}</code>;
  if (segment.italic) node = <em>{node}</em>;
  if (segment.bold) node = <strong>{node}</strong>;
  if (segment.highlight) {
    return (
      <mark
        key={i}
        data-highlight-id={segment.highlight.id}
        className={`hl hl-${segment.highlight.color}${segment.highlight.hasNote ? " has-note" : ""}`}
      >
        {node}
      </mark>
    );
  }
  return <span key={i}>{node}</span>;
}

/**
 * Split each block's text at every inline-style and highlight boundary.
 * Where highlights overlap, the most recent one wins. Blocks with no styles
 * or highlights are left out (rendered as plain text).
 */
function segmentsBySeq(blocks: ReadingBlock[], highlights: Highlight[]): Map<number, Segment[]> {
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

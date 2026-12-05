import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import type { DocumentContent, ReadingBlock } from "@/lib/api";
import { documentPagesQuery } from "@/queries/document";

/** PDF pages fetched at a time. */
export const WINDOW_PAGES = 5;
/** Fetch the next window once the reader is this many pages from the loaded edge. */
const PREFETCH_WITHIN = 2;

type Window = { from: number; to: number };

type WindowResult = {
  data?: DocumentContent;
  isSuccess: boolean;
  isPending: boolean;
  error: Error | null;
};

/** One continuous, de-duplicated run of blocks from every loaded window. */
function combineWindows(results: WindowResult[]) {
  // Windows overlap on blocks that span a page break: keep one of each.
  const bySeq = new Map<number, ReadingBlock>();
  for (const result of results) {
    for (const block of result.data?.blocks ?? []) bySeq.set(block.seq, block);
  }
  return {
    blocks: [...bySeq.values()].sort((a, b) => a.seq - b.seq),
    firstWindowReady: results.some((r) => r.isSuccess),
    pending: results.some((r) => r.isPending),
    error: results.find((r) => r.error)?.error ?? null,
  };
}

/** The `WINDOW_PAGES`-page window containing `page`, with it near the start. */
export function windowAround(page: number, pageCount: number): Window {
  const from = Math.max(1, Math.min(page - 1, pageCount - WINDOW_PAGES + 1));
  return { from, to: Math.min(pageCount, from + WINDOW_PAGES - 1) };
}

/**
 * Text for the reader, a few PDF pages at a time. Starts with one window
 * around the opening page and grows it in either direction as the reader
 * nears an edge. A jump far away replaces the loaded text with a window
 * around the destination. Loaded windows are always adjacent, so the text
 * stays one continuous run.
 */
export function usePagedBlocks(documentId: string, pageCount: number, startPage: number) {
  const queryClient = useQueryClient();
  const [windows, setWindows] = useState<Window[]>(() => [windowAround(startPage, pageCount)]);

  const { blocks, firstWindowReady, pending, error } = useQueries({
    queries: windows.map((w) => documentPagesQuery(documentId, w.from, w.to)),
    combine: combineWindows,
  });

  const from = Math.min(...windows.map((w) => w.from));
  const to = Math.max(...windows.map((w) => w.to));
  const loadingMore = pending && firstWindowReady;

  /** Called as the reader moves: fetch the next/previous window when close to an edge. */
  const onReadingPage = useCallback(
    (page: number) => {
      setWindows((current) => {
        const start = Math.min(...current.map((w) => w.from));
        const end = Math.max(...current.map((w) => w.to));
        let next = current;
        if (page >= end - PREFETCH_WITHIN && end < pageCount) {
          next = [...next, { from: end + 1, to: Math.min(pageCount, end + WINDOW_PAGES) }];
        }
        if (page <= start + PREFETCH_WITHIN && start > 1) {
          next = [{ from: Math.max(1, start - WINDOW_PAGES), to: start - 1 }, ...next];
        }
        return next;
      });
    },
    [pageCount],
  );

  /**
   * Make sure `page` is loaded, for a jump (outline, search, bookmark).
   * Inside or right next to the loaded text it just extends it; farther away
   * it loads a fresh window there and replaces the loaded text.
   */
  const ensurePage = useCallback(
    async (page: number) => {
      const target = windowAround(page, pageCount);
      if (page >= from && page <= to) return;
      await queryClient.ensureQueryData(documentPagesQuery(documentId, target.from, target.to));
      setWindows((current) => {
        const start = Math.min(...current.map((w) => w.from));
        const end = Math.max(...current.map((w) => w.to));
        // Adjacent to what's loaded: extend, keeping the text continuous.
        if (target.from <= end + 1 && target.to >= start - 1) {
          const extra: Window[] = [];
          if (target.from < start) extra.push({ from: target.from, to: start - 1 });
          if (target.to > end) extra.push({ from: end + 1, to: target.to });
          return [...current, ...extra].sort((a, b) => a.from - b.from);
        }
        return [target];
      });
    },
    [documentId, from, pageCount, queryClient, to],
  );

  return { blocks, from, to, firstWindowReady, loadingMore, error, onReadingPage, ensurePage };
}

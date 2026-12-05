import { useEffect, useEffectEvent, useRef } from "react";
import { putReadingSession, type BlockMeta, type SessionTotals } from "@/lib/api";
import type { ReaderLocation } from "./reader-view";

const TICK_MS = 5_000;
const FLUSH_MS = 30_000;
/** Without input for this long, the reader is idle (time stops counting). */
const ACTIVE_WINDOW_MS = 90_000;
/** Idle this long → the next activity starts a new session. */
const NEW_SESSION_AFTER_MS = 5 * 60_000;
const MIN_SECONDS_TO_SAVE = 15;

type Session = {
  id: string;
  startedAt: string;
  activeSeconds: number;
  startSeq: number;
  endSeq: number;
  pages: Set<number>;
  wordsRead: number;
  /** activeSeconds at the last successful save. */
  saved: number;
};

type UseReadingSessionOptions = {
  documentId: string;
  /** The outline: every block's size and page, loaded or not. */
  blocks: BlockMeta[];
  location: ReaderLocation | null;
  /**
   * True when the latest location change came from a jump (outline, search,
   * scrubber, bookmark) rather than reading forward. Jumps don't count words.
   */
  jumpedRef: React.RefObject<boolean>;
};

/**
 * Records reading time and progress as "sessions" on the server.
 * Time counts while the tab is visible and the reader had input in the last
 * 90s. Totals are cumulative, so a retried or repeated save is harmless.
 */
export function useReadingSession({
  documentId,
  blocks,
  location,
  jumpedRef,
}: UseReadingSessionOptions) {
  const session = useRef<Session | null>(null);
  // Time of the last input; set on mount (reading the clock while rendering isn't pure).
  const lastInput = useRef(0);
  const lastSeq = useRef<number | null>(null);
  const wordsBySeq = useRef<number[]>([]);

  useEffect(
    function countWordsPerBlock() {
      wordsBySeq.current = blocks.map((b) => (b.kind === "figure" ? 0 : b.words));
    },
    [blocks],
  );

  function current(seq: number): Session {
    const now = Date.now();
    const s = session.current;
    if (s && now - lastInput.current < NEW_SESSION_AFTER_MS) return s;
    const fresh: Session = {
      id: crypto.randomUUID(),
      startedAt: new Date(now).toISOString(),
      activeSeconds: 0,
      startSeq: seq,
      endSeq: seq,
      pages: new Set(),
      wordsRead: 0,
      saved: 0,
    };
    session.current = fresh;
    return fresh;
  }

  // Track progress through the text. Runs when the reading position moves
  // (not when other parts of `location` or `blocks` change identity); the
  // event reads the latest values.
  const recordLocation = useEffectEvent(() => {
    if (!location) return;
    const seq = location.position.seq;
    const s = current(seq);
    lastInput.current = Date.now();
    for (let k = seq; k <= location.endSeq; k++) {
      const page = blocks[k]?.pageStart;
      if (page != null) s.pages.add(page);
    }
    const previous = lastSeq.current;
    if (previous != null && seq > previous && !jumpedRef.current) {
      const words = wordsBySeq.current;
      for (let k = previous; k < seq; k++) s.wordsRead += words[k] ?? 0;
    }
    jumpedRef.current = false;
    lastSeq.current = seq;
    s.endSeq = Math.max(s.endSeq, location.endSeq);
  });
  const seq = location?.position.seq;
  const offset = location?.position.offset;
  const endSeq = location?.endSeq;
  useEffect(
    function recordLocationWhenItMoves() {
      if (seq !== undefined) recordLocation();
    },
    [seq, offset, endSeq],
  );

  useEffect(
    function trackActivityAndFlush() {
      function save(keepalive = false) {
        const s = session.current;
        if (!s || s.activeSeconds < MIN_SECONDS_TO_SAVE || s.activeSeconds === s.saved) return;
        const totals: SessionTotals = {
          startedAt: s.startedAt,
          activeSeconds: s.activeSeconds,
          startSeq: s.startSeq,
          endSeq: s.endSeq,
          pagesRead: s.pages.size,
          wordsRead: s.wordsRead,
        };
        const sent = s.activeSeconds;
        void putReadingSession(documentId, s.id, totals, { keepalive })
          .then(() => {
            s.saved = Math.max(s.saved, sent);
          })
          .catch(() => {
            // Best effort: the next flush sends the totals again.
          });
      }

      const markInput = () => {
        lastInput.current = Date.now();
      };
      markInput();
      const events = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
      for (const name of events)
        window.addEventListener(name, markInput, { passive: true, capture: true });

      const tick = window.setInterval(() => {
        const s = session.current;
        if (!s || document.visibilityState !== "visible") return;
        if (Date.now() - lastInput.current > ACTIVE_WINDOW_MS) return;
        s.activeSeconds += TICK_MS / 1000;
      }, TICK_MS);
      const flush = window.setInterval(() => save(), FLUSH_MS);
      const onVisibility = () => {
        if (document.visibilityState === "hidden") save(true);
      };
      document.addEventListener("visibilitychange", onVisibility);
      const onPageHide = () => save(true);
      window.addEventListener("pagehide", onPageHide);

      return () => {
        for (const name of events) window.removeEventListener(name, markInput, { capture: true });
        window.clearInterval(tick);
        window.clearInterval(flush);
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("pagehide", onPageHide);
        save(true);
      };
    },
    [documentId],
  );
}

export function countWords(text: string) {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

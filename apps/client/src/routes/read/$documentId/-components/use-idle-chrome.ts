import { useCallback, useEffect, useRef, useState } from "react";

const HIDE_AFTER_MS = 3000;

/**
 * Quiet reader chrome: header and tray appear on mouse movement or a tap in
 * the middle of the page, and fade after a few idle seconds. They stay while
 * `pinned` (a panel is open) or while the pointer rests on them.
 */
export function useIdleChrome(pinned: boolean) {
  const [visible, setVisible] = useState(true);
  // Unpinning (a panel closed) brings the chrome back, so it fades out
  // normally instead of vanishing with the panel. Adjusted while rendering.
  const [wasPinned, setWasPinned] = useState(pinned);
  if (pinned !== wasPinned) {
    setWasPinned(pinned);
    if (!pinned) setVisible(true);
  }
  const hovering = useRef(false);
  const timer = useRef(0);

  const scheduleHide = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (!hovering.current) setVisible(false);
    }, HIDE_AFTER_MS);
  }, []);

  const show = useCallback(() => {
    setVisible(true);
    scheduleHide();
  }, [scheduleHide]);

  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    setVisible(false);
  }, []);

  const toggle = useCallback(() => {
    setVisible((v) => {
      if (!v) scheduleHide();
      return !v;
    });
  }, [scheduleHide]);

  useEffect(
    function showChromeOnMouseMove() {
      let last = 0;
      const onMove = (e: PointerEvent) => {
        if (e.pointerType !== "mouse") return;
        const now = performance.now();
        if (now - last < 150) return;
        last = now;
        show();
      };
      window.addEventListener("pointermove", onMove, { passive: true });
      scheduleHide();
      return () => {
        window.removeEventListener("pointermove", onMove);
        window.clearTimeout(timer.current);
      };
    },
    [show, scheduleHide],
  );

  useEffect(
    function keepChromeWhilePinned() {
      if (pinned) window.clearTimeout(timer.current);
      else scheduleHide();
    },
    [pinned, scheduleHide],
  );

  const hoverProps = {
    onPointerEnter: () => {
      hovering.current = true;
      window.clearTimeout(timer.current);
    },
    onPointerLeave: () => {
      hovering.current = false;
      scheduleHide();
    },
  };

  return { visible: visible || pinned, show, hide, toggle, hoverProps };
}

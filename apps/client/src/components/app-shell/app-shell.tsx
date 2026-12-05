import { Outlet } from "@tanstack/react-router";
import Dock from "./components/dock";

/**
 * Signed-in pages: one scroll viewport (`#app-scroll`) and the floating dock.
 * The reader lives outside this shell.
 */
export default function AppShell() {
  return (
    <div
      id="app-scroll"
      data-scroll-restoration-id="app-scroll"
      // `relative` keeps absolutely positioned descendants (e.g. sr-only
      // labels) inside this viewport instead of stretching the document.
      className="relative h-dvh overflow-y-auto overscroll-contain"
    >
      <Outlet />
      <Dock />
    </div>
  );
}

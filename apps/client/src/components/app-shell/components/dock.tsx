import { Link, type LinkProps } from "@tanstack/react-router";
import { ChartNoAxesColumn, House, LibraryBig, NotebookPen } from "lucide-react";
import type { ReactNode } from "react";
import AddPdfButton from "./add-pdf-button";

const ITEMS: Array<{ to: LinkProps["to"]; label: string; icon: ReactNode; exact?: boolean }> = [
  { to: "/", label: "Home", icon: <House />, exact: true },
  { to: "/library", label: "Library", icon: <LibraryBig /> },
  { to: "/notebook", label: "Notebook", icon: <NotebookPen /> },
  { to: "/stats", label: "Stats", icon: <ChartNoAxesColumn /> },
];

/** Floating pill navigation, the same on phones and desktop. */
export default function Dock() {
  return (
    <nav
      aria-label="Main"
      // The same floating pill on every screen size; lifted clear of the phone's home indicator.
      // Centered with auto margins, not translateX(-50%): an odd width would
      // land the icons on half pixels and blur them.
      className="fixed inset-x-0 bottom-[max(16px,env(safe-area-inset-bottom))] z-40 mx-auto flex w-fit items-center gap-1 rounded-full border border-glass-rim bg-surface-solid/45 p-[7px] shadow-glass backdrop-blur-2xl backdrop-saturate-150 md:bottom-6"
    >
      {ITEMS.map((item) => (
        <Link
          key={item.label}
          to={item.to}
          activeOptions={{ exact: item.exact ?? false }}
          aria-label={item.label}
          title={item.label}
          className="grid size-[46px] place-items-center rounded-full text-fg-muted transition-colors hover:text-fg data-[status=active]:bg-inverse data-[status=active]:text-fg-inverse [&_svg]:size-5"
        >
          {item.icon}
        </Link>
      ))}
      <span aria-hidden="true" className="mx-1 h-6 w-px bg-border" />
      <AddPdfButton />
    </nav>
  );
}

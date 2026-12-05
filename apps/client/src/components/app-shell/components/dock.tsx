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

/** Floating pill navigation; a full-width bottom bar on phones. */
export default function Dock() {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-around gap-1 border-t border-border bg-surface-solid/85 px-2 pt-2 pb-[max(14px,env(safe-area-inset-bottom))] shadow-dock backdrop-blur-xl md:inset-x-auto md:bottom-6 md:left-1/2 md:-translate-x-1/2 md:justify-start md:rounded-full md:border md:p-[7px]"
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
      <span aria-hidden="true" className="mx-1 hidden h-6 w-px bg-border md:block" />
      <AddPdfButton />
    </nav>
  );
}

import { useRouter } from "@tanstack/react-router";
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Keyboard,
  ListTree,
  NotebookPen,
  Search,
} from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { OutlineEntry } from "./outline";

type ReaderHeaderProps = {
  title: string;
  trail: OutlineEntry[];
  visible: boolean;
  outlineOpen: boolean;
  notebookOpen: boolean;
  noteCount: number;
  bookmarked: boolean;
  bookmarkBusy: boolean;
  onToggleBookmark: () => void;
  controlsOpen: boolean;
  onToggleControls: () => void;
  onToggleOutline: () => void;
  onOpenSearch: () => void;
  onToggleNotebook: () => void;
  /** The "Aa" display-settings control. */
  displaySettings: ReactNode;
  hoverProps: React.HTMLAttributes<HTMLElement>;
};

/** Back, breadcrumb (doc / section / subsection) and the reader tools. */
export default function ReaderHeader({
  title,
  trail,
  visible,
  outlineOpen,
  notebookOpen,
  noteCount,
  bookmarked,
  bookmarkBusy,
  onToggleBookmark,
  controlsOpen,
  onToggleControls,
  onToggleOutline,
  onOpenSearch,
  onToggleNotebook,
  displaySettings,
  hoverProps,
}: ReaderHeaderProps) {
  const router = useRouter();

  function back() {
    if (router.history.canGoBack()) router.history.back();
    else void router.navigate({ to: "/library" });
  }

  return (
    <header
      {...hoverProps}
      className={cn(
        "fixed inset-x-0 top-0 z-20 flex h-14 items-center gap-1 bg-page/85 px-2 backdrop-blur-md transition-[opacity,translate] duration-300 ease-standard sm:px-4",
        visible ? "opacity-100" : "pointer-events-none -translate-y-2 opacity-0",
      )}
    >
      <IconButton label="Back" onClick={back}>
        <ArrowLeft />
      </IconButton>
      <IconButton label="Outline (O)" pressed={outlineOpen} onClick={onToggleOutline}>
        <ListTree />
      </IconButton>

      <nav
        aria-label="Location"
        className="mx-2 flex min-w-0 flex-1 items-center gap-1.5 text-sm text-fg-muted"
      >
        <span
          className="max-w-[40%] shrink-0 truncate font-serif text-fg max-sm:max-w-full"
          title={title}
        >
          {title}
        </span>
        {trail.map((entry) => (
          <span key={entry.seq} className="flex min-w-0 items-center gap-1.5 max-sm:hidden">
            <span aria-hidden="true">/</span>
            <span className="truncate" title={entry.text}>
              {entry.text}
            </span>
          </span>
        ))}
      </nav>

      <IconButton
        label={bookmarked ? "Remove bookmark (B)" : "Bookmark this page (B)"}
        pressed={bookmarked}
        disabled={bookmarkBusy}
        onClick={onToggleBookmark}
      >
        {bookmarked ? <BookmarkCheck className="text-accent" /> : <Bookmark />}
      </IconButton>
      <IconButton label="Search in document (/)" onClick={onOpenSearch}>
        <Search />
      </IconButton>
      {displaySettings}
      {/* Keyboard shortcuts are no use on a phone. */}
      <IconButton
        label="Controls & shortcuts (?)"
        pressed={controlsOpen}
        onClick={onToggleControls}
        className="max-md:hidden"
      >
        <Keyboard />
      </IconButton>
      <IconButton label="Notebook (N)" pressed={notebookOpen} onClick={onToggleNotebook}>
        <span className="relative">
          <NotebookPen />
          {noteCount > 0 ? (
            <span className="absolute -top-1.5 -right-2 min-w-4 rounded-full bg-accent px-1 text-center text-xs leading-4 text-fg-inverse">
              {noteCount > 99 ? "99+" : noteCount}
            </span>
          ) : null}
        </span>
      </IconButton>
    </header>
  );
}

type IconButtonProps = React.PropsWithChildren<{
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  className?: string;
  onClick: () => void;
}>;

export function IconButton({
  label,
  pressed,
  disabled,
  className,
  onClick,
  children,
}: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "grid size-10 shrink-0 place-items-center rounded-full text-fg-secondary transition-colors hover:bg-soft hover:text-fg disabled:opacity-50 [&_svg]:size-5",
        pressed && "bg-soft text-fg",
        className,
      )}
    >
      {children}
    </button>
  );
}

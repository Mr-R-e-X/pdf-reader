import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

type ReaderTrayProps = {
  visible: boolean;
  /** "2 of 13 · 46%" */
  location: string;
  /** Page-turn arrows (Pages mode); in Scroll mode you move by scrolling. */
  showPageButtons: boolean;
  onPrev: () => void;
  onNext: () => void;
  hoverProps: React.HTMLAttributes<HTMLElement>;
};

/** Bottom tray: page turns and location. */
export default function ReaderTray({
  visible,
  location,
  showPageButtons,
  onPrev,
  onNext,
  hoverProps,
}: ReaderTrayProps) {
  return (
    <footer
      {...hoverProps}
      className={cn(
        "fixed inset-x-0 bottom-0 z-20 bg-page/85 px-2 pt-2 pb-[max(10px,env(safe-area-inset-bottom))] backdrop-blur-md transition-[opacity,translate] duration-300 ease-standard sm:px-4",
        visible ? "opacity-100" : "pointer-events-none translate-y-2 opacity-0",
      )}
    >
      <div className="mx-auto flex max-w-3xl items-center gap-2">
        {showPageButtons ? (
          <TrayButton label="Previous page" onClick={onPrev}>
            <ChevronLeft />
          </TrayButton>
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="flex justify-center gap-1.5 truncate text-center text-xs text-fg-muted tabular-nums">
            <span>{location}</span>
          </p>
        </div>
        {showPageButtons ? (
          <TrayButton label="Next page" onClick={onNext}>
            <ChevronRight />
          </TrayButton>
        ) : null}
      </div>
    </footer>
  );
}

type TrayButtonProps = React.PropsWithChildren<{
  label: string;
  onClick: () => void;
}>;

function TrayButton({ label, onClick, children }: TrayButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid size-10 shrink-0 place-items-center rounded-full text-fg-secondary transition-colors hover:bg-soft hover:text-fg disabled:opacity-50 [&_svg]:size-5"
    >
      {children}
    </button>
  );
}

import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type SheetSide = "left" | "right" | "bottom";

const SIDES: Record<SheetSide, string> = {
  right:
    "inset-y-0 right-0 w-[min(420px,100vw)] border-l data-starting-style:translate-x-full data-ending-style:translate-x-full",
  left: "inset-y-0 left-0 w-[min(340px,92vw)] border-r data-starting-style:-translate-x-full data-ending-style:-translate-x-full",
  bottom:
    "inset-x-0 bottom-0 max-h-[85dvh] rounded-t-card border-t pb-[env(safe-area-inset-bottom)] data-starting-style:translate-y-full data-ending-style:translate-y-full",
};

type SheetProps = React.PropsWithChildren<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  side?: SheetSide;
  title: ReactNode;
  /** Extra controls in the header row, before the close button. */
  actions?: ReactNode;
  /** Keep the page behind interactive (no backdrop dimming). */
  modal?: boolean;
  /**
   * No header row: the content brings its own heading and close button.
   * The title is still announced to screen readers.
   */
  headless?: boolean;
}>;

/** Slide-over panel (drawer or bottom sheet) built on Base UI Dialog. */
export function Sheet({
  open,
  onOpenChange,
  side = "right",
  title,
  actions,
  modal = true,
  headless = false,
  children,
}: SheetProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange} modal={modal}>
      <Dialog.Portal>
        {modal ? (
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-fg/15 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        ) : null}
        <Dialog.Popup
          className={cn(
            "fixed z-50 flex flex-col border-border bg-surface-solid text-fg shadow-popover outline-none transition-transform duration-250 ease-standard",
            SIDES[side],
          )}
        >
          {side === "bottom" ? (
            <span aria-hidden="true" className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-border" />
          ) : null}
          {headless ? (
            <Dialog.Title className="sr-only">{title}</Dialog.Title>
          ) : (
            <div className="flex items-center gap-2 px-5 pt-4 pb-3">
              <Dialog.Title className="min-w-0 flex-1 truncate font-serif text-lg">
                {title}
              </Dialog.Title>
              {actions}
              <Dialog.Close
                aria-label="Close"
                className="grid size-9 place-items-center rounded-full text-fg-muted hover:bg-soft hover:text-fg [&_svg]:size-5"
              >
                <X aria-hidden="true" />
              </Dialog.Close>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

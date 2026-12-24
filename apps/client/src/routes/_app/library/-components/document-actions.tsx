import { Popover } from "@base-ui/react/popover";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Folder as FolderIcon,
  FolderInput,
  FolderPlus,
  Lock,
  LockOpen,
  Palette,
  Pipette,
  Send,
  Share2,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  deleteDocument,
  setDocumentPrivate,
  shareFile,
  updateCoverColor,
  type LibraryItem,
} from "@/lib/api";
import { useCreateFolder, useMoveToFolder } from "@/hooks/use-folders";
import { COVER_SWATCHES, isLightColor } from "@/lib/covers";
import { IS_LOCAL, IS_MOBILE } from "@/lib/platform";
import { cn } from "@/lib/utils";
import { foldersQuery, libraryQuery } from "@/queries/document";
import { openSendToDevice } from "./share-dialog";

type View = "menu" | "cover" | "folder" | "remove";

type DocumentActionsProps = {
  item: LibraryItem;
  title: string;
  /** Show the button without hover (e.g. failed uploads, list rows). */
  alwaysVisible?: boolean;
};

/**
 * "⋯" on a library cover: one small popover that steps between the menu,
 * the cover colors, and the remove confirmation.
 */
export default function DocumentActions({ item, title, alwaysVisible }: DocumentActionsProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("menu");
  const canColor = item.status === "completed";

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next) setView("menu");
  }

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger
        aria-label={`Actions for ${title}`}
        title="More"
        className={cn(
          "grid size-8 place-items-center rounded-full bg-surface-solid/90 text-fg-secondary shadow-sm transition-[opacity,scale,translate,color] duration-200 ease-standard hover:text-fg [&_svg]:size-4",
          // Touch screens have no hover: always shown on the phone.
          !alwaysVisible &&
            !IS_MOBILE &&
            // Appears on hover with a quick fade; stays while open.
            "-translate-y-1 scale-75 opacity-0 group-hover:translate-y-0 group-hover:scale-100 group-hover:opacity-100 focus-visible:translate-y-0 focus-visible:scale-100 focus-visible:opacity-100 data-popup-open:translate-y-0 data-popup-open:scale-100 data-popup-open:opacity-100",
        )}
      >
        <Ellipsis aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={8} className="z-50">
          <Popover.Popup className="rounded-card border border-border bg-surface-solid p-1.5 text-sm text-fg shadow-popover outline-none transition-[opacity,scale] duration-150 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
            {view === "menu" ? (
              <div className="flex w-48 flex-col">
                {canColor ? (
                  <MenuRow icon={<Palette />} onClick={() => setView("cover")}>
                    Cover color
                    <ChevronRight aria-hidden="true" className="ml-auto text-fg-muted" />
                  </MenuRow>
                ) : null}
                {IS_LOCAL ? (
                  <MenuRow icon={<FolderInput />} onClick={() => setView("folder")}>
                    Move to folder
                    <ChevronRight aria-hidden="true" className="ml-auto text-fg-muted" />
                  </MenuRow>
                ) : null}
                {IS_LOCAL ? <PrivacyRow item={item} onDone={() => onOpenChange(false)} /> : null}
                {IS_MOBILE ? (
                  <>
                    <MenuRow
                      icon={<Share2 />}
                      onClick={() => {
                        onOpenChange(false);
                        shareFile(item.id).catch((error: unknown) =>
                          toast.error(
                            error instanceof Error ? error.message : "Couldn’t share it.",
                          ),
                        );
                      }}
                    >
                      Share file…
                    </MenuRow>
                    <MenuRow
                      icon={<Send />}
                      onClick={() => {
                        onOpenChange(false);
                        openSendToDevice([item.id]);
                      }}
                    >
                      Send to a device…
                    </MenuRow>
                  </>
                ) : null}
                <MenuRow icon={<Trash2 />} danger onClick={() => setView("remove")}>
                  Remove
                </MenuRow>
              </div>
            ) : null}
            {view === "cover" ? <CoverView item={item} onBack={() => setView("menu")} /> : null}
            {view === "folder" ? (
              <FolderView
                item={item}
                onBack={() => setView("menu")}
                onDone={() => onOpenChange(false)}
              />
            ) : null}
            {view === "remove" ? (
              <RemoveView id={item.id} onCancel={() => onOpenChange(false)} />
            ) : null}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

type MenuRowProps = React.PropsWithChildren<{
  icon: React.ReactNode;
  danger?: boolean;
  onClick: () => void;
}>;

function MenuRow({ icon, danger, onClick, children }: MenuRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center gap-2.5 rounded-control px-2.5 py-2 text-left transition-colors [&_svg]:size-4 [&_svg]:shrink-0",
        danger
          ? "text-danger hover:bg-danger/10"
          : "text-fg-secondary hover:bg-soft hover:text-fg [&>svg:first-child]:text-fg-muted",
      )}
    >
      {icon}
      {children}
    </button>
  );
}

/** Keep a PDF off phones, or share it again; shows at once, the request follows. */
function PrivacyRow({ item, onDone }: { item: LibraryItem; onDone: () => void }) {
  const queryClient = useQueryClient();
  const isPrivate = item.isPrivate ?? false;

  function toggle() {
    const next = !isPrivate;
    const setPrivate = (value: boolean) =>
      queryClient.setQueryData(libraryQuery().queryKey, (data) =>
        data
          ? {
              ...data,
              items: data.items.map((i) => (i.id === item.id ? { ...i, isPrivate: value } : i)),
            }
          : data,
      );
    setPrivate(next);
    onDone();
    setDocumentPrivate(item.id, next).catch(() => {
      setPrivate(isPrivate);
      toast.error(next ? "Couldn’t make this PDF private." : "Couldn’t share this PDF again.");
    });
  }

  return isPrivate ? (
    <MenuRow icon={<LockOpen />} onClick={toggle}>
      Share with phones
    </MenuRow>
  ) : (
    <MenuRow icon={<Lock />} onClick={toggle}>
      Keep private
    </MenuRow>
  );
}

type CoverViewProps = {
  item: LibraryItem;
  onBack: () => void;
};

/** Swatches, a custom color, and a quiet reset. */
function CoverView({ item, onBack }: CoverViewProps) {
  const queryClient = useQueryClient();
  const current = item.coverColor ?? null;
  const save = useSaveCoverColor(item.id);
  const isPreset = COVER_SWATCHES.some((s) => s.hex === current);
  const custom = current && !isPreset ? current : null;

  // Show the change at once; the request follows (debounced for the color wheel).
  function pick(color: string | null, debounce = false) {
    queryClient.setQueryData(libraryQuery().queryKey, (data) =>
      data
        ? {
            ...data,
            items: data.items.map((i) => (i.id === item.id ? { ...i, coverColor: color } : i)),
          }
        : data,
    );
    save(color, debounce);
  }

  return (
    <div className="w-56 p-1.5">
      <div className="mb-3 flex items-center gap-1">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="-ml-1 grid size-6 place-items-center rounded-full text-fg-muted hover:bg-soft hover:text-fg [&_svg]:size-4"
        >
          <ChevronLeft aria-hidden="true" />
        </button>
        <span className="label">Cover</span>
        {current ? (
          <button
            type="button"
            onClick={() => pick(null)}
            className="ml-auto text-xs text-fg-muted hover:text-fg"
          >
            {item.hasThumbnail ? "Use first page" : "Reset"}
          </button>
        ) : null}
      </div>
      <div role="radiogroup" aria-label="Cover color" className="grid grid-cols-6 gap-1.5">
        {COVER_SWATCHES.map((swatch) => (
          <Swatch
            key={swatch.hex}
            color={swatch.hex}
            label={swatch.name}
            selected={current === swatch.hex}
            onClick={() => pick(swatch.hex)}
          />
        ))}
        {/* Custom: the native color wheel behind a swatch. */}
        <label
          title="Custom color"
          className={cn(
            "relative grid aspect-square cursor-pointer place-items-center rounded-full border border-dashed border-border-strong text-fg-muted transition-transform hover:scale-110 hover:text-fg [&_svg]:size-3.5",
            custom &&
              "border-solid border-fg/10 ring-2 ring-fg ring-offset-2 ring-offset-surface-solid",
            custom && (isLightColor(custom) ? "text-fg" : "text-cover-fg"),
          )}
          style={custom ? { backgroundColor: custom } : undefined}
        >
          {custom ? <Check aria-hidden="true" /> : <Pipette aria-hidden="true" />}
          <span className="sr-only">Custom color</span>
          <input
            type="color"
            value={current ?? "#3b4a3d"}
            onChange={(e) => pick(e.target.value, true)}
            className="sr-only"
          />
        </label>
      </div>
    </div>
  );
}

type SwatchProps = {
  color: string;
  label: string;
  selected: boolean;
  onClick: () => void;
};

function Swatch({ color, label, selected, onClick }: SwatchProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      title={label}
      onClick={onClick}
      style={{ backgroundColor: color }}
      className={cn(
        "grid aspect-square place-items-center rounded-full border border-fg/10 transition-transform hover:scale-110 [&_svg]:size-3.5",
        isLightColor(color) ? "text-fg" : "text-cover-fg",
        selected && "ring-2 ring-fg ring-offset-2 ring-offset-surface-solid",
      )}
    >
      {selected ? <Check aria-hidden="true" /> : null}
    </button>
  );
}

type FolderViewProps = {
  item: LibraryItem;
  onBack: () => void;
  onDone: () => void;
};

/** Pick a folder for this PDF, take it out of one, or make a new one for it. */
function FolderView({ item, onBack, onDone }: FolderViewProps) {
  const folders = useQuery(foldersQuery()).data ?? [];
  const move = useMoveToFolder();
  const create = useCreateFolder();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const current = item.folderId ?? null;

  function choose(folderId: string | null, folderName?: string) {
    onDone();
    if (folderId === current) return;
    // Not mutate()'s callbacks: those are dropped once this view unmounts (the menu closes).
    move.mutateAsync({ id: item.id, folderId }).then(
      () => toast.success(folderName ? `Moved to ${folderName}` : "Taken out of its folder"),
      (error: Error) => toast.error("Couldn’t move it", { description: error.message }),
    );
  }

  async function createAndMove(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const folder = await create.mutateAsync(trimmed).catch(() => null);
    if (folder) choose(folder.id, folder.name);
  }

  return (
    <div className="w-56">
      <div className="mb-1 flex items-center gap-1 px-1.5 pt-1.5">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="-ml-1 grid size-6 place-items-center rounded-full text-fg-muted hover:bg-soft hover:text-fg [&_svg]:size-4"
        >
          <ChevronLeft aria-hidden="true" />
        </button>
        <span className="label">Move to</span>
      </div>
      <div role="radiogroup" aria-label="Folder" className="flex max-h-64 flex-col overflow-y-auto">
        {folders.map((folder) => (
          <FolderRow
            key={folder.id}
            selected={current === folder.id}
            onClick={() => choose(folder.id, folder.name)}
          >
            {folder.name}
          </FolderRow>
        ))}
        {current ? (
          <FolderRow selected={false} muted onClick={() => choose(null)}>
            No folder
          </FolderRow>
        ) : null}
      </div>
      {creating ? (
        <form onSubmit={createAndMove} className="p-1.5">
          <input
            aria-label="New folder name"
            // The reader just asked for this field.
            autoFocus
            value={name}
            maxLength={80}
            placeholder="Folder name"
            disabled={create.isPending}
            onChange={(event) => {
              setName(event.target.value);
              create.reset();
            }}
            className="h-8 w-full rounded-control border border-border bg-surface-solid px-2.5 text-sm outline-none placeholder:text-fg-muted focus:border-accent"
          />
          {create.isError ? (
            <p role="alert" className="mt-1.5 text-xs text-danger">
              {create.error.message}
            </p>
          ) : null}
        </form>
      ) : (
        <MenuRow icon={<FolderPlus />} onClick={() => setCreating(true)}>
          New folder…
        </MenuRow>
      )}
    </div>
  );
}

type FolderRowProps = React.PropsWithChildren<{
  selected: boolean;
  muted?: boolean;
  onClick: () => void;
}>;

function FolderRow({ selected, muted, onClick, children }: FolderRowProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onClick}
      className={cn(
        "flex items-center gap-2.5 rounded-control px-2.5 py-2 text-left transition-colors hover:bg-soft hover:text-fg [&_svg]:size-4 [&_svg]:shrink-0",
        muted ? "text-fg-muted" : "text-fg-secondary",
        selected && "text-fg",
      )}
    >
      <FolderIcon aria-hidden="true" className="text-fg-muted" />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {selected ? <Check aria-hidden="true" /> : null}
    </button>
  );
}

type RemoveViewProps = {
  id: string;
  onCancel: () => void;
};

function RemoveView({ id, onCancel }: RemoveViewProps) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => deleteDocument(id),
    onSuccess: () =>
      Promise.all([
        queryClient.refetchQueries({ queryKey: ["library"] }),
        queryClient.refetchQueries({ queryKey: ["stats-summary"] }),
        queryClient.refetchQueries({ queryKey: ["highlights"] }),
      ]),
  });

  return (
    <div className="flex w-56 flex-col gap-3 p-2">
      <p className="text-fg-secondary">Remove with its highlights and notes?</p>
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="danger"
          onClick={() => remove.mutate()}
          disabled={remove.isPending}
          // Focus the destructive choice the reader just asked for.
          autoFocus
        >
          {remove.isPending ? "Removing…" : "Remove"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={remove.isPending}>
          Cancel
        </Button>
      </div>
      {remove.isError ? (
        <p role="alert" className="text-xs text-danger">
          {remove.error.message}
        </p>
      ) : null}
    </div>
  );
}

/** Saves the color, waiting a moment when asked (dragging the color wheel). */
function useSaveCoverColor(id: string) {
  const queryClient = useQueryClient();
  const timer = useRef(0);
  const mutation = useMutation({
    mutationFn: (color: string | null) => updateCoverColor(id, color),
    onSettled: () =>
      Promise.all([
        queryClient.refetchQueries({ queryKey: ["library"] }),
        queryClient.refetchQueries({ queryKey: ["stats-summary"] }),
      ]),
  });

  useEffect(function cancelPendingSaveOnUnmount() {
    return () => window.clearTimeout(timer.current);
  }, []);

  return (color: string | null, debounce: boolean) => {
    window.clearTimeout(timer.current);
    if (debounce) timer.current = window.setTimeout(() => mutation.mutate(color), 300);
    else mutation.mutate(color);
  };
}

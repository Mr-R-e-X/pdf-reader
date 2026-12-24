import { Ellipsis, Folder as FolderIcon, FolderPlus, Library, Pencil, Trash2 } from "lucide-react";
import { useState, type DragEvent, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  useCreateFolder,
  useDeleteFolder,
  useMoveToFolder,
  useRenameFolder,
} from "@/hooks/use-folders";
import type { Folder, LibraryItem } from "@/lib/api";
import { IS_DESKTOP } from "@/lib/platform";
import { cn } from "@/lib/utils";

/** Drag type for a library cover being dropped on a folder. */
const DOCUMENT_DRAG_TYPE = "application/x-margin-document";

/** Lets a cover or row be dragged onto a folder chip (desktop app). */
export function documentDragProps(documentId: string) {
  if (!IS_DESKTOP) return {};
  return {
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.setData(DOCUMENT_DRAG_TYPE, documentId);
      event.dataTransfer.effectAllowed = "move";
    },
  };
}

type LibraryFoldersProps = {
  folders: Folder[];
  items: LibraryItem[];
  /** The open folder's id; undefined = the whole library. */
  active: string | undefined;
  onSelect: (folderId: string | undefined) => void;
};

/**
 * Folder chips above the library: "All PDFs", one per folder (with a count),
 * and "New folder". Drop a cover on a chip to file it there.
 */
export default function LibraryFolders({ folders, items, active, onSelect }: LibraryFoldersProps) {
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Folder | null>(null);
  const create = useCreateFolder();
  const rename = useRenameFolder();
  const move = useMoveToFolder();

  const counts = new Map<string, number>();
  for (const item of items) {
    if (item.folderId) counts.set(item.folderId, (counts.get(item.folderId) ?? 0) + 1);
  }

  function file(documentId: string, folder: Folder | null) {
    const item = items.find((i) => i.id === documentId);
    if (!item || (item.folderId ?? null) === (folder?.id ?? null)) return;
    move.mutate(
      { id: documentId, folderId: folder?.id ?? null },
      {
        onSuccess: () =>
          toast.success(folder ? `Moved to ${folder.name}` : "Taken out of its folder"),
        onError: (error) => toast.error("Couldn’t move it", { description: error.message }),
      },
    );
  }

  return (
    <div role="tablist" aria-label="Folders" className="mb-8 flex flex-wrap items-center gap-2">
      <Chip
        active={!active}
        icon={<Library />}
        label="All PDFs"
        count={items.length}
        onClick={() => onSelect(undefined)}
        onDropDocument={(id) => file(id, null)}
      />
      {folders.map((folder) =>
        renaming === folder.id ? (
          <NameInput
            key={folder.id}
            label={`Rename ${folder.name}`}
            initial={folder.name}
            onCancel={() => setRenaming(null)}
            onSubmit={(name) =>
              name === folder.name
                ? Promise.resolve()
                : rename.mutateAsync({ id: folder.id, name }).then(() => undefined)
            }
            onDone={() => setRenaming(null)}
          />
        ) : (
          <Chip
            key={folder.id}
            active={active === folder.id}
            icon={<FolderIcon />}
            label={folder.name}
            count={counts.get(folder.id) ?? 0}
            onClick={() => onSelect(folder.id)}
            onDropDocument={(id) => file(id, folder)}
            menu={
              <FolderMenu
                name={folder.name}
                onRename={() => setRenaming(folder.id)}
                onDelete={() => setDeleting(folder)}
              />
            }
          />
        ),
      )}
      {creating ? (
        <NameInput
          label="New folder name"
          initial=""
          onCancel={() => setCreating(false)}
          onSubmit={(name) => create.mutateAsync(name).then((folder) => onSelect(folder.id))}
          onDone={() => setCreating(false)}
        />
      ) : (
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-border-strong px-3 text-sm text-fg-muted transition-colors hover:border-fg-muted hover:text-fg [&_svg]:size-4"
        >
          <FolderPlus aria-hidden="true" />
          New folder
        </button>
      )}
      <DeleteFolderDialog
        folder={deleting}
        count={deleting ? (counts.get(deleting.id) ?? 0) : 0}
        onClose={() => setDeleting(null)}
        onDeleted={(id) => {
          if (active === id) onSelect(undefined);
        }}
      />
    </div>
  );
}

type ChipProps = {
  active: boolean;
  icon: ReactNode;
  label: string;
  count: number;
  onClick: () => void;
  onDropDocument: (documentId: string) => void;
  menu?: ReactNode;
};

function Chip({ active, icon, label, count, onClick, onDropDocument, menu }: ChipProps) {
  const [over, setOver] = useState(false);

  function accepts(event: DragEvent) {
    return event.dataTransfer.types.includes(DOCUMENT_DRAG_TYPE);
  }

  return (
    <span
      onDragOver={(event) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false);
        const id = event.dataTransfer.getData(DOCUMENT_DRAG_TYPE);
        if (!id) return;
        event.preventDefault();
        onDropDocument(id);
      }}
      className={cn(
        "inline-flex h-8 max-w-full items-center rounded-full border text-sm transition-colors",
        active
          ? "border-transparent bg-inverse text-fg-inverse"
          : "border-border text-fg-secondary hover:bg-soft hover:text-fg",
        over && "border-accent bg-soft text-fg ring-2 ring-accent/30",
      )}
    >
      <button
        type="button"
        role="tab"
        aria-selected={active}
        onClick={onClick}
        className={cn(
          "inline-flex h-full min-w-0 items-center gap-1.5 pl-3 [&_svg]:size-4 [&_svg]:shrink-0",
          active && menu ? "pr-1" : "pr-3",
        )}
      >
        <span aria-hidden="true" className={active ? "opacity-80" : "text-fg-muted"}>
          {icon}
        </span>
        <span className="truncate">{label}</span>
        <span
          className={cn("text-xs tabular-nums", active ? "text-fg-inverse/70" : "text-fg-muted")}
        >
          {count}
        </span>
      </button>
      {active && menu ? menu : null}
    </span>
  );
}

type FolderMenuProps = {
  name: string;
  onRename: () => void;
  onDelete: () => void;
};

function FolderMenu({ name, onRename, onDelete }: FolderMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Folder actions for ${name}`}
        title="Folder actions"
        className="mr-1 grid size-6 place-items-center rounded-full text-fg-inverse/80 hover:bg-fg-inverse/15 hover:text-fg-inverse [&_svg]:size-4"
      >
        <Ellipsis aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-40">
        <DropdownMenuItem onClick={onRename}>
          <Pencil aria-hidden="true" />
          Rename
        </DropdownMenuItem>
        <DropdownMenuItem variant="danger" onClick={onDelete}>
          <Trash2 aria-hidden="true" />
          Delete folder
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type NameInputProps = {
  label: string;
  initial: string;
  onSubmit: (name: string) => Promise<unknown>;
  onCancel: () => void;
  onDone: () => void;
};

/** An inline name field in chip form: Enter saves, Escape (or leaving it empty) cancels. */
function NameInput({ label, initial, onSubmit, onCancel, onDone }: NameInputProps) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(event?: FormEvent) {
    event?.preventDefault();
    if (saving) return;
    const name = value.trim();
    if (!name) return onCancel();
    setSaving(true);
    try {
      await onSubmit(name);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="relative">
      <input
        aria-label={label}
        aria-invalid={error ? true : undefined}
        // The reader just asked for this field.
        autoFocus
        value={value}
        maxLength={80}
        placeholder="Folder name"
        disabled={saving}
        onChange={(event) => {
          setValue(event.target.value);
          setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") onCancel();
        }}
        onBlur={() => {
          // Leaving a field with a problem shown keeps it open to fix.
          if (!error) void save();
        }}
        className={cn(
          "h-8 w-44 rounded-full border border-accent bg-surface-solid px-3 text-sm text-fg outline-none placeholder:text-fg-muted",
          error && "border-danger",
        )}
      />
      {error ? (
        <p
          role="alert"
          className="absolute top-full left-0 z-10 mt-1.5 w-64 rounded-control bg-surface-solid px-2.5 py-1.5 text-xs text-danger shadow-popover"
        >
          {error}
        </p>
      ) : null}
    </form>
  );
}

type DeleteFolderDialogProps = {
  folder: Folder | null;
  count: number;
  onClose: () => void;
  onDeleted: (id: string) => void;
};

function DeleteFolderDialog({ folder, count, onClose, onDeleted }: DeleteFolderDialogProps) {
  const remove = useDeleteFolder();

  function confirm() {
    if (!folder) return;
    const { id, name } = folder;
    onClose();
    toast.promise(remove.mutateAsync(id), {
      loading: `Deleting ${name}…`,
      success: () => {
        onDeleted(id);
        return { message: `Deleted ${name}` };
      },
      error: (error: Error) => ({ message: `Couldn’t delete ${name}`, description: error.message }),
    });
  }

  return (
    <AlertDialog open={folder !== null} onOpenChange={(open) => (open ? null : onClose())}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{folder?.name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            {count === 0
              ? "It’s empty, so nothing else changes."
              : `The ${count === 1 ? "PDF" : `${count} PDFs`} in it stay in your library, with their highlights and progress.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="danger" onClick={confirm}>
            Delete folder
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

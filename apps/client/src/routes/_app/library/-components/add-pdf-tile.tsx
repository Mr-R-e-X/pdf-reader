import { useQuery } from "@tanstack/react-query";
import { LoaderCircle, Plus } from "lucide-react";
import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { reportBatch, useUploadDocument } from "@/hooks/use-upload-document";
import { limitsHint } from "@/lib/limits";
import { cn } from "@/lib/utils";
import { myAccessQuery } from "@/queries/access";

type AddPdfTileProps = {
  /** New PDFs go into this folder (desktop app). */
  folderId?: string;
};

/** First grid tile: drop PDFs on it, or click to browse (several at once is fine). */
export default function AddPdfTile({ folderId }: AddPdfTileProps) {
  const input = useRef<HTMLInputElement>(null);
  const upload = useUploadDocument();
  const [dragging, setDragging] = useState(false);
  const limits = useQuery(myAccessQuery()).data?.limits;
  const [count, setCount] = useState(0);
  // The upload hook refuses anything that isn't a real PDF.
  function send(list: FileList | null | undefined) {
    const files = list ? Array.from(list) : [];
    if (files.length === 0) return;
    setCount(files.length);
    upload.mutate({ files, folderId }, { onSuccess: reportBatch });
  }

  function onDrop(event: DragEvent) {
    // Only files: a cover dragged onto the tile isn't an upload.
    if (!event.dataTransfer.types.includes("Files")) return setDragging(false);
    event.preventDefault();
    setDragging(false);
    send(event.dataTransfer.files);
  }

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    send(event.target.files);
    event.target.value = "";
  }

  const error = upload.isError ? upload.error.message : null;

  return (
    <>
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        disabled={upload.isPending}
        className={cn(
          "flex aspect-[3/4.3] w-full flex-col items-center justify-center gap-2.5 rounded-md border-[1.5px] border-dashed border-border-strong p-4 text-center text-fg-secondary transition-colors",
          dragging && "border-accent bg-soft",
        )}
      >
        <span className="grid size-12 place-items-center rounded-full bg-soft text-accent [&_svg]:size-5">
          {upload.isPending ? (
            <LoaderCircle className="animate-spin" aria-hidden="true" />
          ) : (
            <Plus aria-hidden="true" />
          )}
        </span>
        <b className="font-serif text-base font-normal text-fg">
          {upload.isPending ? (count > 1 ? `Adding ${count} PDFs…` : "Uploading…") : "Add PDFs"}
        </b>
        <span className="text-xs text-fg-muted">Drop them here or browse</span>
        {limits ? <span className="text-xs text-fg-muted/80">{limitsHint(limits)}</span> : null}
      </button>
      {error ? (
        <p role="alert" className="mt-2 text-xs text-danger">
          {error}
        </p>
      ) : null}
      <input
        ref={input}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        className="hidden"
        onChange={onChange}
      />
    </>
  );
}

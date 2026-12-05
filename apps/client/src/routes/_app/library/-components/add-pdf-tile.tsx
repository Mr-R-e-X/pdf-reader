import { LoaderCircle, Plus } from "lucide-react";
import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { isPdfFile, useUploadDocument } from "@/hooks/use-upload-document";
import { cn } from "@/lib/utils";

/** First grid tile: drop a PDF on it, or click to browse. */
export default function AddPdfTile() {
  const input = useRef<HTMLInputElement>(null);
  const upload = useUploadDocument();
  const [dragging, setDragging] = useState(false);
  const [rejected, setRejected] = useState(false);

  function send(file: File | undefined) {
    if (!file) return;
    if (!isPdfFile(file)) {
      setRejected(true);
      return;
    }
    setRejected(false);
    upload.mutate(file);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    send(event.dataTransfer.files[0]);
  }

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    send(event.target.files?.[0]);
    event.target.value = "";
  }

  const error = rejected
    ? "Only PDF files can be added."
    : upload.isError
      ? upload.error.message
      : null;

  return (
    <>
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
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
          {upload.isPending ? "Uploading…" : "Add a PDF"}
        </b>
        <span className="text-xs text-fg-muted">Drop it here or browse</span>
      </button>
      {error ? (
        <p role="alert" className="mt-2 text-xs text-danger">
          {error}
        </p>
      ) : null}
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={onChange}
      />
    </>
  );
}

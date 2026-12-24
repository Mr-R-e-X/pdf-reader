import { useNavigate, useRouterState } from "@tanstack/react-router";
import { LoaderCircle, Plus } from "lucide-react";
import { useEffect, useRef, type ChangeEvent } from "react";
import { reportBatch, useUploadDocument } from "@/hooks/use-upload-document";

const ERROR_VISIBLE_MS = 4000;

/**
 * "Add PDF" pill in the dock: picks one or more PDFs, uploads them, then shows
 * the library. With a library folder open, they go into that folder.
 */
export default function AddPdfButton() {
  const input = useRef<HTMLInputElement>(null);
  const upload = useUploadDocument();
  const navigate = useNavigate();
  const folderId = useRouterState({
    select: (state) =>
      state.location.pathname === "/library"
        ? (state.location.search as { folder?: string }).folder
        : undefined,
  });

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;
    upload.mutate(
      { files, folderId },
      {
        onSuccess: (result) => {
          reportBatch(result);
          void navigate({ to: "/library", search: folderId ? { folder: folderId } : {} });
        },
      },
    );
  }

  const { isError, reset } = upload;
  useEffect(
    function hideErrorAfterAWhile() {
      if (!isError) return;
      const timer = window.setTimeout(reset, ERROR_VISIBLE_MS);
      return () => window.clearTimeout(timer);
    },
    [isError, reset],
  );

  return (
    <div className="relative">
      {upload.isError ? (
        <p
          role="alert"
          className="absolute right-0 bottom-full mb-4 animate-in rounded-full bg-inverse px-3.5 py-2 text-xs whitespace-nowrap text-fg-inverse shadow-popover duration-200 fade-in-0 slide-in-from-bottom-1"
        >
          {upload.error.message}
        </p>
      ) : null}
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={upload.isPending}
        aria-label="Add PDF"
        title="Add PDF"
        className="flex h-[46px] w-[46px] items-center justify-center gap-2 rounded-full bg-soft/70 font-medium text-fg disabled:opacity-70 md:w-auto md:pr-[18px] md:pl-[14px] [&_svg]:size-5"
      >
        {upload.isPending ? <LoaderCircle className="animate-spin" /> : <Plus />}
        <span className="hidden text-sm md:inline">
          {upload.isPending ? "Uploading…" : "Add PDF"}
        </span>
      </button>
      <input
        ref={input}
        type="file"
        // Steer the picker to PDFs; the upload hook still checks the file itself.
        accept=".pdf,application/pdf"
        multiple
        className="hidden"
        onChange={onChange}
      />
    </div>
  );
}

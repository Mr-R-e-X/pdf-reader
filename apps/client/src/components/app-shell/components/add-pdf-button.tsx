import { useNavigate } from "@tanstack/react-router";
import { LoaderCircle, Plus } from "lucide-react";
import { useEffect, useRef, type ChangeEvent } from "react";
import { useUploadDocument } from "@/hooks/use-upload-document";

const ERROR_VISIBLE_MS = 4000;

/** "Add PDF" pill in the dock: picks a PDF, uploads it, then shows the library. */
export default function AddPdfButton() {
  const input = useRef<HTMLInputElement>(null);
  const upload = useUploadDocument();
  const navigate = useNavigate();

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    upload.mutate(file, { onSuccess: () => void navigate({ to: "/library" }) });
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
        className="hidden"
        onChange={onChange}
      />
    </div>
  );
}

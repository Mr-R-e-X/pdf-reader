import { useNavigate } from "@tanstack/react-router";
import { LoaderCircle, Plus } from "lucide-react";
import { useRef, type ChangeEvent } from "react";
import { useUploadDocument } from "@/hooks/use-upload-document";

/** "Add PDF" pill in the dock: picks a file, uploads it, then shows the library. */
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

  return (
    <>
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={upload.isPending}
        aria-label="Add PDF"
        title={upload.isError ? upload.error.message : "Add PDF"}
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
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={onChange}
      />
    </>
  );
}

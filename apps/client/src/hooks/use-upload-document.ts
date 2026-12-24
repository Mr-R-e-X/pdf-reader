import { useMutation, useQueryClient } from "@tanstack/react-query";
import { uploadDocument } from "@/lib/api";
import { isTooLarge, tooLargeMessage } from "@/lib/limits";
import { IS_DESKTOP } from "@/lib/platform";
import { toast } from "sonner";
import { myAccessQuery } from "@/queries/access";

export const NOT_A_PDF = "Only PDF files can be added.";

export type UploadResult = {
  added: number;
  failed: Array<{ name: string; message: string }>;
};

type UploadInput = {
  files: File[];
  /** File them straight into this folder (desktop app). */
  folderId?: string | null;
};

/**
 * Upload one or more PDFs, one after another, refreshing the library as each
 * lands so its cover appears straight away. Anything that isn't a real PDF,
 * or is too large, is refused before it's sent (the server checks again, and
 * also checks the page count).
 *
 * One file that fails rejects the mutation, for showing next to the control.
 * With several, the rest still go in and the failures come back in the result.
 */
export function useUploadDocument() {
  const queryClient = useQueryClient();

  async function uploadOne(file: File, folderId: string | null | undefined) {
    if (!(await isPdfFile(file))) throw new Error(NOT_A_PDF);
    // The desktop app reads PDFs on this computer: no upload limits.
    if (!IS_DESKTOP) {
      // The member's own size limit (the page limit needs the server to read the file).
      const { limits } = await queryClient.ensureQueryData(myAccessQuery());
      if (limits && isTooLarge(file, limits)) throw new Error(tooLargeMessage(limits));
    }
    await uploadDocument(file, { folderId });
    await queryClient.refetchQueries({ queryKey: ["library"] });
  }

  return useMutation({
    mutationKey: ["upload-document"],
    mutationFn: async ({ files, folderId }: UploadInput): Promise<UploadResult> => {
      if (files.length === 1) {
        await uploadOne(files[0]!, folderId);
        return { added: 1, failed: [] };
      }
      const result: UploadResult = { added: 0, failed: [] };
      for (const file of files) {
        try {
          await uploadOne(file, folderId);
          result.added++;
        } catch (error) {
          result.failed.push({
            name: file.name,
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }
      return result;
    },
    onSettled: () =>
      Promise.all([
        queryClient.refetchQueries({ queryKey: ["library"] }),
        queryClient.refetchQueries({ queryKey: ["stats-summary"] }),
      ]),
  });
}

/** A toast for a batch of several PDFs: how many went in, and which didn't. */
export function reportBatch({ added, failed }: UploadResult) {
  if (added + failed.length < 2) return;
  const plural = (n: number) => `${n} PDF${n === 1 ? "" : "s"}`;
  if (failed.length === 0) {
    toast.success(`Added ${plural(added)}`, {
      description: "They’ll be ready to read in a moment.",
    });
    return;
  }
  const detail = failed
    .slice(0, 3)
    .map((f) => `${f.name}: ${f.message}`)
    .join(" · ");
  const more = failed.length > 3 ? ` · and ${failed.length - 3} more` : "";
  const title =
    added === 0
      ? `Couldn’t add these ${plural(failed.length)}`
      : `Added ${added} of ${plural(added + failed.length)}`;
  toast.error(title, { description: detail + more, duration: 10_000 });
}

/**
 * A real PDF: a ".pdf" name, a PDF content type (or none), and the "%PDF-"
 * signature within the first kilobyte — so a renamed image or document is
 * caught before uploading.
 */
export async function isPdfFile(file: File) {
  if (!/\.pdf$/i.test(file.name)) return false;
  if (file.type && file.type !== "application/pdf") return false;
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  return new TextDecoder("latin1").decode(head).includes("%PDF-");
}

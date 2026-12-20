import { useMutation, useQueryClient } from "@tanstack/react-query";
import { uploadDocument } from "@/lib/api";
import { isTooLarge, tooLargeMessage } from "@/lib/limits";
import { IS_DESKTOP } from "@/lib/platform";
import { myAccessQuery } from "@/queries/access";

export const NOT_A_PDF = "Only PDF files can be added.";

/**
 * Upload a PDF and refresh everything that lists documents. Anything that
 * isn't a real PDF, or is too large, is refused before it's sent (the server
 * checks again, and also checks the page count).
 */
export function useUploadDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: ["upload-document"],
    mutationFn: async (file: File) => {
      if (!(await isPdfFile(file))) throw new Error(NOT_A_PDF);
      // The desktop app reads PDFs on this computer: no upload limits.
      if (IS_DESKTOP) return uploadDocument(file);
      // The member's own size limit (the page limit needs the server to read the file).
      const { limits } = await queryClient.ensureQueryData(myAccessQuery());
      if (limits && isTooLarge(file, limits)) throw new Error(tooLargeMessage(limits));
      return uploadDocument(file);
    },
    onSuccess: () =>
      Promise.all([
        queryClient.refetchQueries({ queryKey: ["library"] }),
        queryClient.refetchQueries({ queryKey: ["stats-summary"] }),
      ]),
  });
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

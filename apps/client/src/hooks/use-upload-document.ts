import { useMutation, useQueryClient } from "@tanstack/react-query";
import { uploadDocument } from "@/lib/api";

/** Upload a PDF and refresh everything that lists documents. */
export function useUploadDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: ["upload-document"],
    mutationFn: uploadDocument,
    onSuccess: () =>
      Promise.all([
        queryClient.refetchQueries({ queryKey: ["library"] }),
        queryClient.refetchQueries({ queryKey: ["stats-summary"] }),
      ]),
  });
}

/** True when the file looks like a PDF (by type or extension). */
export function isPdfFile(file: File) {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

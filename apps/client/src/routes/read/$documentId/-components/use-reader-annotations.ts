import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  createBookmark,
  createHighlight,
  deleteBookmark,
  deleteHighlight,
  updateHighlight,
  type HighlightColor,
} from "@/lib/api";
import { annotationsQuery } from "@/queries/document";
import type { ReaderSelection } from "./reader-view";

/** Bookmark and highlight mutations for one document. */
export function useReaderAnnotations(documentId: string) {
  const queryClient = useQueryClient();

  const refetch = () =>
    Promise.all([
      queryClient.refetchQueries({ queryKey: annotationsQuery(documentId).queryKey }),
      // Cross-document lists (Notebook, dashboard) show these too.
      queryClient.refetchQueries({ queryKey: ["highlights"] }),
    ]);

  const addBookmark = useMutation({
    mutationFn: (seq: number) => createBookmark(documentId, { seq }),
    onSuccess: refetch,
  });
  const removeBookmarks = useMutation({
    mutationFn: (ids: string[]) => Promise.all(ids.map((id) => deleteBookmark(documentId, id))),
    onSuccess: refetch,
  });
  const addHighlight = useMutation({
    mutationFn: (input: { selection: ReaderSelection; color: HighlightColor }) =>
      createHighlight(documentId, {
        startSeq: input.selection.start.seq,
        startOffset: input.selection.start.offset,
        endSeq: input.selection.end.seq,
        endOffset: input.selection.end.offset,
        color: input.color,
      }),
    onSuccess: refetch,
  });
  const editHighlight = useMutation({
    mutationFn: (input: { id: string; color?: HighlightColor; note?: string | null }) =>
      updateHighlight(documentId, input.id, { color: input.color, note: input.note }),
    onSuccess: refetch,
  });
  const removeHighlight = useMutation({
    mutationFn: (id: string) => deleteHighlight(documentId, id),
    onSuccess: refetch,
  });

  const failed = [addHighlight, editHighlight, removeHighlight, addBookmark, removeBookmarks].find(
    (m) => m.isError,
  );

  return {
    addBookmark,
    removeBookmarks,
    addHighlight,
    editHighlight,
    removeHighlight,
    error: failed?.error ?? null,
    resetErrors: () => {
      for (const m of [addHighlight, editHighlight, removeHighlight, addBookmark, removeBookmarks])
        m.reset();
    },
  };
}

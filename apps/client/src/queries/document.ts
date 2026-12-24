import { queryOptions } from "@tanstack/react-query";
import {
  fetchAnnotations,
  fetchDocumentContent,
  fetchDocumentOutline,
  fetchDocumentPages,
  fetchFolders,
  fetchLibrary,
} from "@/lib/api";
import { IS_DESKTOP } from "@/lib/platform";

export function libraryQuery() {
  return queryOptions({
    queryKey: ["library"],
    queryFn: ({ signal }) => fetchLibrary(signal),
    // Keep polling while any upload is still being parsed.
    refetchInterval: ({ state: { data } }) =>
      data?.items.some((item) => item.status === "processing") ? 1_500 : false,
  });
}

export function documentContentQuery(id: string) {
  return queryOptions({
    queryKey: ["document-content", id],
    queryFn: ({ signal }) => fetchDocumentContent(id, signal),
    // Parsed text never changes.
    staleTime: Infinity,
  });
}

export function annotationsQuery(id: string) {
  return queryOptions({
    queryKey: ["annotations", id],
    queryFn: ({ signal }) => fetchAnnotations(id, signal),
  });
}

/** Block positions and headings for the whole document (no body text). */
export function documentOutlineQuery(id: string) {
  return queryOptions({
    queryKey: ["document-outline", id],
    queryFn: ({ signal }) => fetchDocumentOutline(id, signal),
    staleTime: Infinity,
  });
}

/** The text of PDF pages `from`–`to` (inclusive). */
export function documentPagesQuery(id: string, from: number, to: number) {
  return queryOptions({
    queryKey: ["document-pages", id, from, to],
    queryFn: ({ signal }) => fetchDocumentPages(id, from, to, signal),
    // Parsed text never changes.
    staleTime: Infinity,
  });
}

/** Library folders (desktop app only; the web has none yet). */
export function foldersQuery() {
  return queryOptions({
    queryKey: ["folders"],
    queryFn: ({ signal }) => fetchFolders(signal).then((data) => data.folders),
    enabled: IS_DESKTOP,
  });
}

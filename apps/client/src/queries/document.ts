import { queryOptions } from "@tanstack/react-query";
import { fetchAnnotations, fetchDocumentContent, fetchLibrary } from "@/lib/api";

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

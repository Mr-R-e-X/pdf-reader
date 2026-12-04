import { queryOptions } from "@tanstack/react-query";
import { fetchDocumentStatus } from "@/lib/api";

export function documentStatusQuery(id: string) {
  return queryOptions({
    queryKey: ["document-status", id],
    queryFn: ({ signal }) => fetchDocumentStatus(id, signal),
    staleTime: 1_000,
    refetchInterval: ({ state: { data } }) =>
      data?.status === "queued" || data?.status === "processing" ? 1_500 : false,
  });
}

import { queryOptions } from "@tanstack/react-query";
import { fetchAllHighlights } from "@/lib/api";

/** Every highlight the user has, across documents (Notebook, dashboard). */
export function allHighlightsQuery() {
  return queryOptions({
    queryKey: ["highlights"],
    queryFn: ({ signal }) => fetchAllHighlights(signal),
  });
}

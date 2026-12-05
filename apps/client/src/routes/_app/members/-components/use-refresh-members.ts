import { useQueryClient } from "@tanstack/react-query";

/** After any change: reload the member list and the waiting requests (and the menu badge). */
export function useRefreshMembers() {
  const queryClient = useQueryClient();
  return () => queryClient.refetchQueries({ queryKey: ["admin"] });
}

import { queryOptions } from "@tanstack/react-query";
import { fetchAccessRequests, fetchMembers, fetchMyAccess } from "@/lib/api";

/** The signed-in account's access: admin, member, or none (with their request). */
export function myAccessQuery() {
  return queryOptions({
    queryKey: ["access", "me"],
    queryFn: ({ signal }) => fetchMyAccess(signal),
  });
}

/** Admin: everyone on the allowlist (the admin first), with the limit defaults and ceiling. */
export function membersQuery() {
  return queryOptions({
    queryKey: ["admin", "members"],
    queryFn: ({ signal }) => fetchMembers(signal),
  });
}

/** Admin: requests waiting for a decision. */
export function accessRequestsQuery() {
  return queryOptions({
    queryKey: ["admin", "requests"],
    queryFn: ({ signal }) => fetchAccessRequests(signal).then((r) => r.requests),
  });
}

import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { PageContentNarrow, PageHeader } from "@/components/app-shell";
import { ErrorMessage } from "@/components/ui/error-message";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/lib/session";
import { accessRequestsQuery, membersQuery } from "@/queries/access";
import InviteForm from "./-components/invite-form";
import MemberList from "./-components/member-list";
import RequestList from "./-components/request-list";

/** Admin only: who can use Margin, invites, and requests waiting for a decision. */
export const Route = createFileRoute("/_app/members/")({
  beforeLoad: ({ context }) => requireAdmin(context),
  head: () => ({ meta: [{ title: "Members · Margin" }] }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(membersQuery()),
      context.queryClient.ensureQueryData(accessRequestsQuery()),
    ]).catch(() => undefined),
  component: Members,
});

function Members() {
  const members = useQuery(membersQuery());
  const requests = useQuery(accessRequestsQuery());

  return (
    <PageContentNarrow>
      <PageHeader title="Members" />
      <InviteForm members={members.data?.members ?? []} />

      {requests.data && requests.data.length > 0 ? <RequestList requests={requests.data} /> : null}

      {members.status === "pending" ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : null}
      {members.status === "error" ? (
        <ErrorMessage message={members.error.message} onRetry={() => void members.refetch()} />
      ) : null}
      {members.status === "success" ? <MemberList {...members.data} /> : null}
    </PageContentNarrow>
  );
}

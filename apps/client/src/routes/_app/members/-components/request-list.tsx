import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { decideAccessRequest, type AccessRequest } from "@/lib/api";
import { relativeTime } from "@/lib/format";
import Avatar from "./avatar";
import { emailNote } from "./email-note";
import { useRefreshMembers } from "./use-refresh-members";

/** People who signed in and asked to be let in; hidden when there are none. */
export default function RequestList({ requests }: { requests: AccessRequest[] }) {
  return (
    <section aria-labelledby="requests-heading" className="mb-14">
      <h2 id="requests-heading" className="mb-4 flex items-center gap-2 label">
        Requests
        <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 tracking-normal text-fg-inverse tabular-nums">
          {requests.length}
        </span>
      </h2>
      <ul className="flex flex-col divide-y divide-border">
        {requests.map((request) => (
          <RequestRow key={request.id} request={request} />
        ))}
      </ul>
    </section>
  );
}

function RequestRow({ request }: { request: AccessRequest }) {
  const refresh = useRefreshMembers();
  const decide = useMutation({
    mutationFn: (decision: "approve" | "deny") => decideAccessRequest(request.id, decision),
    onSuccess: refresh,
  });
  const who = request.name || request.email;

  function approve() {
    toast.promise(decide.mutateAsync("approve"), {
      loading: `Approving ${who}…`,
      success: (result) => ({
        message: `Approved ${who}`,
        description: emailNote(result.email, request.email),
      }),
      error: (error: Error) => ({ message: `Couldn’t approve ${who}`, description: error.message }),
    });
  }

  function deny() {
    toast.promise(decide.mutateAsync("deny"), {
      loading: `Denying ${who}…`,
      success: { message: `Denied ${who}`, description: "They can ask again later." },
      error: (error: Error) => ({ message: `Couldn’t deny ${who}`, description: error.message }),
    });
  }

  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-3 py-4">
      <Avatar label={request.name || request.email} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-fg">{request.name}</p>
        <p className="truncate text-sm text-fg-muted">
          {request.email} · {relativeTime(request.createdAt)}
        </p>
        {request.message ? (
          <p className="mt-2 text-sm whitespace-pre-line text-fg-secondary">“{request.message}”</p>
        ) : null}
      </div>
      <div className="flex w-full gap-2 pl-14 sm:w-auto sm:pl-0">
        <Button size="sm" variant="ghost" disabled={decide.isPending} onClick={deny}>
          Deny
        </Button>
        <Button size="sm" variant="primary" disabled={decide.isPending} onClick={approve}>
          Approve
        </Button>
      </div>
    </li>
  );
}

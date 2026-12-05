import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { requestAccess, type AccessInfo } from "@/lib/api";
import { relativeTime } from "@/lib/format";
import { myAccessQuery } from "@/queries/access";
import SignedInAs from "./signed-in-as";

type AccessStatusProps = {
  email: string;
  request: NonNullable<AccessInfo["request"]>;
  checking: boolean;
  onCheckAgain: () => void;
};

/** After asking: waiting for a decision, or turned down (with a way to ask again). */
export default function AccessStatus({
  email,
  request,
  checking,
  onCheckAgain,
}: AccessStatusProps) {
  const queryClient = useQueryClient();
  const askAgain = useMutation({
    mutationFn: () => requestAccess(),
    onSuccess: () => queryClient.refetchQueries({ queryKey: myAccessQuery().queryKey }),
  });
  const denied = request.status === "denied";

  return (
    <section aria-labelledby="access-heading" className="flex flex-col gap-8 text-center">
      <div>
        <h1 id="access-heading" className="font-serif text-4xl font-light tracking-tight">
          {denied ? "Not this time." : "Request sent."}
        </h1>
        <p className="mt-3 text-fg-secondary">
          {denied
            ? "Your request wasn’t approved. You can ask again, or sign in with another account."
            : "You’ll be let in as soon as it’s approved."}
        </p>
        {denied ? null : <p className="mt-6 label">Sent {relativeTime(request.createdAt)}</p>}
      </div>

      {denied ? (
        <div className="flex flex-col gap-3">
          <Button
            variant="secondary"
            className="h-12 w-full"
            disabled={askAgain.isPending}
            onClick={() => askAgain.mutate()}
          >
            {askAgain.isPending ? "Sending…" : "Ask again"}
          </Button>
          {askAgain.isError ? (
            <p role="alert" className="text-sm text-danger">
              {askAgain.error.message}
            </p>
          ) : null}
        </div>
      ) : (
        <Button
          variant="secondary"
          className="h-12 w-full"
          disabled={checking}
          onClick={onCheckAgain}
        >
          {checking ? "Checking…" : "Check again"}
        </Button>
      )}

      <SignedInAs email={email} action="Sign out" />
    </section>
  );
}

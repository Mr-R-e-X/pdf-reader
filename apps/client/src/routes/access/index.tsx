import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Navigate, redirect } from "@tanstack/react-router";
import { Spinner } from "@/components/ui/spinner";
import { ApiError } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { IS_DESKTOP } from "@/lib/platform";
import { myAccessQuery } from "@/queries/access";
import AccessStatus from "./-components/access-status";
import RequestForm from "./-components/request-form";

/** Invite-only gate: signed in with Google, but not on the allowlist (yet). */
export const Route = createFileRoute("/access/")({
  ssr: false,
  // The desktop app has no allowlist.
  beforeLoad: () => {
    if (IS_DESKTOP) throw redirect({ to: "/", replace: true });
  },
  head: () => ({ meta: [{ title: "Request access · Margin" }] }),
  component: AccessPage,
});

function AccessPage() {
  const session = authClient.useSession();
  const access = useQuery({ ...myAccessQuery(), staleTime: 0 });

  if (!session.isPending && !session.data) return <Navigate to="/login" replace />;
  if (access.error instanceof ApiError && access.error.status === 401) {
    return <Navigate to="/login" replace />;
  }
  if (access.data && access.data.access !== "none") return <Navigate to="/" replace />;

  return (
    <main className="grid min-h-dvh place-items-center bg-page px-5 py-12 text-fg">
      <div className="w-full max-w-sm">
        <p className="mb-12 text-center font-serif text-2xl italic">margin</p>
        {access.data ? (
          access.data.request ? (
            <AccessStatus
              email={access.data.user.email}
              request={access.data.request}
              checking={access.isFetching}
              onCheckAgain={() => void access.refetch()}
            />
          ) : (
            <RequestForm email={access.data.user.email} />
          )
        ) : access.isError ? (
          <div className="flex flex-col items-center gap-4 text-center">
            <p className="text-fg-secondary">{access.error.message}</p>
            <button
              type="button"
              onClick={() => void access.refetch()}
              className="text-sm text-fg underline-offset-4 hover:underline"
            >
              Try again
            </button>
          </div>
        ) : (
          <div className="flex justify-center text-fg-muted">
            <Spinner />
          </div>
        )}
      </div>
    </main>
  );
}

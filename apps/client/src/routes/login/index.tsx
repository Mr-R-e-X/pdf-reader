import { createFileRoute, Navigate, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { IS_DESKTOP } from "@/lib/platform";
import { safeRedirectPath } from "@/lib/session";

export const Route = createFileRoute("/login/")({
  validateSearch: (search: Record<string, unknown>): { error?: string; redirect?: string } => {
    const redirect = safeRedirectPath(search.redirect);
    return {
      ...(typeof search.error === "string" ? { error: search.error } : {}),
      ...(redirect ? { redirect } : {}),
    };
  },
  // Nobody signs in to the desktop app (cloud save will, later).
  beforeLoad: () => {
    if (IS_DESKTOP) throw redirect({ to: "/", replace: true });
  },
  head: () => ({
    meta: [{ title: "Sign in · Margin" }],
  }),
  component: Login,
});

const TOO_MANY_ATTEMPTS = "Too many sign-in attempts. Try again in a few minutes.";

function Login() {
  const { data: session } = authClient.useSession();
  const { error: callbackError, redirect } = Route.useSearch();
  const [pending, setPending] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string>();

  if (session) return <Navigate to={redirect ?? "/"} replace />;

  async function continueWithGoogle() {
    setPending(true);
    setAttempted(true);
    setError(undefined);

    const callbackURL = new URL(redirect ?? "/", window.location.origin);
    const errorCallbackURL = new URL("/login", window.location.origin);
    if (redirect) errorCallbackURL.searchParams.set("redirect", redirect);

    try {
      const { error } = await authClient.signIn.social({
        provider: "google",
        callbackURL: callbackURL.href,
        errorCallbackURL: errorCallbackURL.href,
      });

      if (!error) return;

      setError(
        error.status === 503
          ? "Google sign-in is unavailable right now."
          : error.status === 429
            ? TOO_MANY_ATTEMPTS
            : "Couldn’t start Google sign-in. Please try again.",
      );
    } catch {
      setError("Couldn’t reach the sign-in server. Please try again.");
    }

    setPending(false);
  }

  const message =
    error ??
    (!attempted && callbackError
      ? callbackError === "rate_limited"
        ? TOO_MANY_ATTEMPTS
        : "Google sign-in didn’t complete. Please try again."
      : undefined);

  return (
    <main className="grid min-h-dvh place-items-center px-5 py-12">
      <div className="w-full max-w-sm">
        <p className="mb-12 text-center font-serif text-2xl italic">margin</p>
        <section aria-labelledby="login-heading" className="flex flex-col gap-8 text-center">
          <div>
            <h1 id="login-heading" className="font-serif text-4xl font-light tracking-tight">
              A quiet place to read.
            </h1>
            <p className="mt-3 text-fg-secondary">
              Sign in with Google to open your library, or to start one.
            </p>
          </div>
          <Button
            size="md"
            className="h-12 w-full"
            disabled={pending}
            onClick={continueWithGoogle}
            icon={<GoogleMark />}
          >
            {pending ? "Opening Google…" : "Continue with Google"}
          </Button>
          {message ? (
            <p role="alert" className="text-sm text-danger">
              {message}
            </p>
          ) : null}
        </section>
      </div>
    </main>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

import type { QueryClient } from "@tanstack/react-query";
import { notFound, redirect } from "@tanstack/react-router";
import { myAccessQuery } from "@/queries/access";
import { ApiError } from "./api.ts";
import { authClient } from "./auth-client.ts";
import { IS_DESKTOP } from "./platform.ts";

/** How long a checked access status is trusted while moving between pages. */
const ACCESS_FRESH_MS = 60_000;

/**
 * `beforeLoad` guard for signed-in pages: returns the user and what they may
 * do. Visitors go to /login (and back to `returnTo` afterwards); signed-in
 * accounts that aren't on the allowlist go to /access.
 */
export async function requireUser(queryClient: QueryClient, returnTo: string) {
  // The desktop app keeps its library on this computer: nobody signs in.
  if (IS_DESKTOP) return LOCAL_PROFILE;

  const session = await authClient.getSession().catch(() => null);
  if (!session?.data) throw toLogin(returnTo);

  const info = await queryClient
    .fetchQuery({ ...myAccessQuery(), staleTime: ACCESS_FRESH_MS })
    .catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 401) throw toLogin(returnTo);
      throw error;
    });
  if (info.access === "none") throw redirect({ to: "/access", replace: true });

  return { user: session.data.user, access: info.access, isAdmin: info.access === "admin" };
}

/** Who "you" are in the desktop app until cloud save signs you in. */
const LOCAL_PROFILE = {
  user: { id: "local", name: "", email: "" },
  access: "member" as const,
  isAdmin: false,
};

/** `beforeLoad` guard for admin pages; everyone else sees the 404 page. */
export function requireAdmin(context: { isAdmin: boolean }) {
  if (!context.isAdmin) throw notFound();
}

function toLogin(returnTo: string) {
  return redirect({
    to: "/login",
    search: returnTo === "/" ? {} : { redirect: returnTo },
    replace: true,
  });
}

/** Only same-site paths are allowed as post-login destinations. */
export function safeRedirectPath(value: unknown): string | undefined {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//")
    ? value
    : undefined;
}

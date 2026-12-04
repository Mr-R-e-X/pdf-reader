import { redirect } from "@tanstack/react-router";
import { authClient } from "./auth-client.ts";

/**
 * `beforeLoad` guard for signed-in pages: returns the user, or sends the
 * visitor to /login and back to `returnTo` afterwards.
 */
export async function requireUser(returnTo: string) {
  const session = await authClient.getSession().catch(() => null);
  if (!session?.data) {
    throw redirect({
      to: "/login",
      search: returnTo === "/" ? {} : { redirect: returnTo },
      replace: true,
    });
  }
  return session.data.user;
}

/** Only same-site paths are allowed as post-login destinations. */
export function safeRedirectPath(value: unknown): string | undefined {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//")
    ? value
    : undefined;
}

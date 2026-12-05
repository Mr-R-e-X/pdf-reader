import { createFileRoute } from "@tanstack/react-router";
import AppShell from "@/components/app-shell";
import { requireUser } from "@/lib/session";

/** Signed-in pages with the dock: dashboard, library, notebook, stats. */
export const Route = createFileRoute("/_app")({
  ssr: false,
  beforeLoad: ({ context, location }) => requireUser(context.queryClient, location.href),
  component: AppShell,
});

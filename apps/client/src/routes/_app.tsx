import { createFileRoute } from "@tanstack/react-router";
import AppShell from "@/components/app-shell";
import { useIncomingFiles } from "@/hooks/use-incoming-files";
import { requireUser } from "@/lib/session";

/** Signed-in pages with the dock: dashboard, library, notebook, stats. */
export const Route = createFileRoute("/_app")({
  ssr: false,
  beforeLoad: ({ context, location }) => requireUser(context.queryClient, location.href),
  component: AppLayout,
});

function AppLayout() {
  useIncomingFiles();
  return <AppShell />;
}

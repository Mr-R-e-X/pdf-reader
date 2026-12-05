import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRouter as createTanStackRouter } from "@tanstack/react-router";
import NotFound from "./components/not-found";
import { ApiError, isAccessRequired } from "./lib/api";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  // Access was revoked mid-visit: any 403 "access_required" sends them to /access.
  function onError(error: unknown) {
    if (!isAccessRequired(error)) return;
    queryClient.removeQueries({ queryKey: ["access"] });
    void router.navigate({ to: "/access", replace: true });
  }

  const queryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        // 4xx answers (not found, forbidden, invalid) won't change on retry.
        retry: (failureCount, error) =>
          !(error instanceof ApiError && error.status < 500) && failureCount < 3,
      },
    },
  });
  const router = createTanStackRouter({
    routeTree,
    context: { queryClient },
    Wrap: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
    scrollRestoration: true,
    scrollToTopSelectors: ["#app-scroll"],
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    // Any URL that matches no route.
    defaultNotFoundComponent: () => <NotFound />,
  });

  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}

import type { QueryClient } from "@tanstack/react-query";
import { HeadContent, Scripts, createRootRouteWithContext } from "@tanstack/react-router";

import { Toaster } from "@/components/ui/sonner";
import { IS_DESKTOP } from "@/lib/platform";
// Bundled faces for the desktop app (offline); the web uses Google Fonts.
import desktopFontsCss from "../styles/fonts/desktop.css?url";
import appCss from "../styles.css?url";

// UI and reading faces. Browsers only download the faces a page actually uses.
const FONTS_URL =
  "https://fonts.googleapis.com/css2?" +
  [
    "family=Literata:ital,opsz,wght@0,7..72,300;0,7..72,400;0,7..72,500;1,7..72,300;1,7..72,400",
    "family=DM+Sans:wght@400;500",
    "family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400",
    "family=EB+Garamond:ital,wght@0,400;0,500;1,400",
    "family=IBM+Plex+Sans:ital,wght@0,400;0,500;1,400",
    "family=IBM+Plex+Mono:wght@400;500",
  ].join("&") +
  "&display=swap";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#F2EBDD" },
      { title: "Margin" },
    ],
    links: [
      ...(IS_DESKTOP
        ? [{ rel: "stylesheet", href: desktopFontsCss }]
        : [
            { rel: "preconnect", href: "https://fonts.googleapis.com" },
            {
              rel: "preconnect",
              href: "https://fonts.gstatic.com",
              crossOrigin: "anonymous" as const,
            },
            { rel: "stylesheet", href: FONTS_URL },
          ]),
      { rel: "stylesheet", href: appCss },
    ],
  }),
  shellComponent: RootDocument,
});

function RootDocument({ children }: React.PropsWithChildren) {
  return (
    <html lang="en" className="bg-page font-sans text-fg antialiased">
      <head>
        <HeadContent />
      </head>
      <body className="min-h-dvh">
        {children}
        <Toaster />
        <Scripts />
      </body>
    </html>
  );
}

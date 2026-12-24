import { defineConfig } from "vite";

import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";

import viteReact from "@vitejs/plugin-react";

const config = defineConfig(({ mode }) => {
  // `--mode desktop` / `--mode mobile`: a static SPA the Electron app serves
  // from margin://app, or the phone app from its own 127.0.0.1 server.
  const desktop = mode === "desktop" || mode === "mobile";
  return {
    resolve: { tsconfigPaths: true },
    // The SPA prerender starts `vite preview` and fetches its URL. Where
    // `localhost` is IPv6 first (EAS's build machines), the server listened on
    // ::1 and the fetch went to 127.0.0.1, so the build failed. One address.
    preview: { host: "127.0.0.1" },
    plugins: [
      tailwindcss(),
      tanstackStart(
        desktop ? { spa: { enabled: true, prerender: { outputPath: "/index.html" } } } : {},
      ),
      viteReact(),
    ],
  };
});

export default config;

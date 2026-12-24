import { defineConfig } from "vite";

import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";

import viteReact from "@vitejs/plugin-react";

const config = defineConfig(({ mode }) => {
  // `--mode desktop`: a static SPA the Electron app serves from margin://app.
  const desktop = mode === "desktop";
  return {
    resolve: { tsconfigPaths: true },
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

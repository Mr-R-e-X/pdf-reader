import { defineConfig } from "vite-plus";

export default defineConfig({
  defaultPackage: "./apps/client",
  fmt: {
    singleQuote: false,
    semi: true,
    ignorePatterns: ["**/routeTree.gen.ts", "**/drizzle/meta/**"],
  },
  lint: {
    plugins: ["typescript"],
    options: {
      typeAware: false,
      typeCheck: false,
    },
    overrides: [
      {
        files: ["apps/client/**"],
        plugins: ["react"],
      },
      {
        files: ["apps/server/**", "apps/pdf-reader/**"],
        env: {
          node: true,
        },
        rules: {
          "no-console": "off",
        },
      },
    ],
  },
});

import { workflowTransform } from "../workflow-plugin.ts";

const result = await Bun.build({
  entrypoints: ["./src/index.ts"],
  outdir: "./build",
  target: "bun",
  packages: "external",
  external: ["#db/client", "#db/schema"],
  plugins: [workflowTransform],
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exitCode = 1;
}

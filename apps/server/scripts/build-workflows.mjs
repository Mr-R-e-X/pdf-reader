import { StandaloneBuilder } from "@workflow/builders";
import { fileURLToPath } from "node:url";
import pkg from "../package.json" with { type: "json" };

const output = "./.well-known/workflow/v1";
const externalPackages = Object.keys(pkg.dependencies).filter(
  (name) => name !== "workflow" && !name.startsWith("@workflow/"),
);

await new StandaloneBuilder({
  buildTarget: "standalone",
  workingDir: fileURLToPath(new URL("..", import.meta.url)),
  dirs: ["./src/documents", "./src/email"],
  workflowsBundlePath: `${output}/flow.mjs`,
  stepsBundlePath: `${output}/__step_registrations.mjs`,
  webhookBundlePath: `${output}/webhook.mjs`,
  externalPackages: [...externalPackages, "#db/client", "#db/schema"],
}).build();

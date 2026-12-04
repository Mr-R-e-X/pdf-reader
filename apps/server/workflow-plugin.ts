import { applySwcTransform } from "@workflow/builders";
import type { BunPlugin } from "bun";
import { relative } from "node:path";

const projectRoot = import.meta.dir;

export const workflowTransform: BunPlugin = {
  name: "workflow-transform",
  setup(build) {
    build.onLoad({ filter: /[/\\]apps[/\\]server[/\\]src[/\\].*\.ts$/ }, async ({ path }) => {
      const source = await Bun.file(path).text();
      if (!/['"]use (?:workflow|step)['"]/.test(source)) return { contents: source, loader: "ts" };

      const filename = relative(projectRoot, path);
      const { code } = await applySwcTransform(filename, source, "step", path, projectRoot);
      return { contents: code, loader: "js" };
    });
  },
};

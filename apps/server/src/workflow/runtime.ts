import { createWorld } from "@workflow/world-postgres";
import { setWorld } from "workflow/runtime";
import { env } from "../lib/env.ts";

export async function startWorkflowRuntime(flowUrl: URL) {
  const { POST } = (await import(flowUrl.href)) as {
    POST: (request: Request) => Promise<Response>;
  };
  const namespace = env.WORKFLOW_QUEUE_NAMESPACE;
  // Bun's undici Agent does not provide the close() call used during shutdown.
  process.env.WORKFLOW_NODE_HTTP ??= "1";
  const world = createWorld({
    connectionString: env.WORKFLOW_POSTGRES_URL ?? env.DATABASE_URL,
    namespace,
    jobPrefix: "pdfreader_",
    queueConcurrency: 2,
    applicationManagedShutdown: true,
  });
  setWorld(world);

  world.registerHandler(namespace ? `__${namespace}_wkf_workflow_` : "__wkf_workflow_", POST);
  try {
    await world.start();
    return world;
  } catch (error) {
    await world.close?.();
    throw error;
  }
}

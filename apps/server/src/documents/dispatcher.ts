import { setTimeout } from "node:timers/promises";
import { asc, eq, isNull } from "drizzle-orm";
import { start } from "workflow/api";
import { db } from "#db/client";
import { documentUploads } from "#db/schema";
import { processPdfUpload } from "./workflow.ts";

export async function dispatchPdfUploads(signal: AbortSignal) {
  while (!signal.aborted) {
    try {
      for (let count = 0; count < 8 && !signal.aborted; count++) {
        if (!(await dispatchNextUpload())) break;
      }
    } catch (error) {
      console.error("Couldn’t dispatch PDF uploads", error);
    }
    await setTimeout(1_000, undefined, { signal }).catch((error) => {
      if (!signal.aborted) throw error;
    });
  }
}

function dispatchNextUpload() {
  return db.transaction(async (tx) => {
    const [upload] = await tx
      .select({ id: documentUploads.id })
      .from(documentUploads)
      .where(isNull(documentUploads.workflowRunId))
      .orderBy(asc(documentUploads.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });

    if (!upload) return false;

    const run = await start(processPdfUpload, [upload.id]);
    await tx
      .update(documentUploads)
      .set({ workflowRunId: run.runId })
      .where(eq(documentUploads.id, upload.id));
    return true;
  });
}

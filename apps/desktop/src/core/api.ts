import {
  createLocalApi as createCoreApi,
  createRemote,
  type Db,
  type ShareController,
} from "@pdf-reader/local-core";
import { createNodePlatform, pdfPathFor } from "./node-platform.ts";

export { pdfPathFor };
export { HIGHLIGHT_COLORS } from "@pdf-reader/local-core";

export type LocalApiOptions = {
  db: Db;
  /** Where original PDFs are kept (`<id>.pdf`). */
  pdfDir: string;
  /** Hand an upload to the parser. */
  enqueue: (uploadId: string, pdfPath: string) => void;
  /** Dev only: the renderer's origin (a Vite dev server) allowed to call in. */
  devOrigin?: string;
  /** Share to phone (see share.ts). */
  share?: ShareController;
};

/**
 * The desktop app's backend: the routes `apps/client/src/lib/api.ts` calls,
 * answering with the same JSON as `apps/server`, over the local library.
 * Served on `margin://app/api/*` (see main/protocol.ts). The routes live in
 * @pdf-reader/local-core, shared with the phone app.
 */
export function createLocalApi({ db, pdfDir, enqueue, devOrigin, share }: LocalApiOptions) {
  const platform = createNodePlatform(pdfDir);
  const queue = (id: string) => enqueue(id, pdfPathFor(pdfDir, id));
  return createCoreApi({
    db,
    platform,
    enqueue: queue,
    devOrigin,
    share,
    remote: createRemote({ db, platform, enqueue: queue }),
  });
}

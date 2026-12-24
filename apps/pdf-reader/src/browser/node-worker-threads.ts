// node:worker_threads for the browser bundle: never used there (pool.ts and
// worker.ts take the web Worker path), but the imports must resolve.
export const Worker = undefined;
export const parentPort = null;

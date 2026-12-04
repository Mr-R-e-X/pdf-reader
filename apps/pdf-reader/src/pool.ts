import { availableParallelism, cpus } from "node:os";
import type { ParsedPage } from "./types.ts";
import type { ChunkRequest, ChunkResponse } from "./worker.ts";

const MAX_POOL_SIZE = 8;

function coreCount(): number {
  // Under Bun, availableParallelism() can return undefined once pdf.js's
  // legacy build has loaded, so try several sources.
  for (const read of [
    () => availableParallelism(),
    () => cpus().length,
    () => navigator.hardwareConcurrency,
  ]) {
    try {
      const n = read();
      if (Number.isInteger(n) && n > 0) return n;
    } catch {
      // try the next source
    }
  }
  return 1;
}

/** Default number of worker threads: all cores but one, capped. */
export const DEFAULT_POOL_SIZE = Math.max(1, Math.min(MAX_POOL_SIZE, coreCount() - 1));

type Job = {
  id: number;
  bytes: Uint8Array;
  pages: number[];
  signal?: AbortSignal;
  resolve: (pages: ParsedPage[]) => void;
  reject: (error: Error) => void;
};

/** Bun Workers support ref/unref, which the DOM lib types omit. */
type BunWorker = Worker & { ref(): void; unref(): void };

type Slot = { worker: BunWorker; job: Job | null };

const slots: Slot[] = [];
// Grows to the largest concurrency any caller has asked for.
let poolLimit = DEFAULT_POOL_SIZE;
const queue: Job[] = [];
let nextId = 1;

function toError(err: { name: string; message: string }): Error {
  const error = new Error(err.message);
  error.name = err.name;
  return error;
}

function spawn(): Slot {
  const worker = new Worker(new URL("./worker.ts", import.meta.url)) as BunWorker;
  const slot: Slot = { worker, job: null };

  worker.onmessage = (event: MessageEvent<ChunkResponse>) => {
    const job = slot.job;
    if (!job || job.id !== event.data.id) return;
    slot.job = null;
    worker.unref();
    if ("error" in event.data) job.reject(toError(event.data.error));
    else job.resolve(JSON.parse(event.data.pagesJson) as ParsedPage[]);
    pump();
  };

  worker.onerror = (event: ErrorEvent) => {
    // A crashed worker can't be trusted: fail its job and replace it.
    const job = slot.job;
    slot.job = null;
    worker.terminate();
    const index = slots.indexOf(slot);
    if (index !== -1) slots.splice(index, 1);
    job?.reject(new Error(`PDF worker crashed: ${event.message}`));
    pump();
  };

  // Idle workers must not keep the process alive.
  worker.unref();
  slots.push(slot);
  return slot;
}

function pump(): void {
  while (queue.length > 0) {
    let slot = slots.find((s) => s.job === null);
    if (!slot) {
      if (slots.length >= poolLimit) return;
      slot = spawn();
    }
    const job = queue.shift()!;
    // Skip work nobody is waiting for any more (caller failed or gave up).
    if (job.signal?.aborted) {
      job.reject(abortError(job.signal));
      continue;
    }
    slot.job = job;
    slot.worker.ref();
    const request: ChunkRequest = { id: job.id, bytes: job.bytes, pages: job.pages };
    if (job.bytes.buffer instanceof SharedArrayBuffer) {
      // Shared memory: every worker reads the same bytes, nothing is copied.
      slot.worker.postMessage(request);
    } else {
      // Transfer the per-chunk copy instead of cloning it again.
      slot.worker.postMessage(request, [job.bytes.buffer as ArrayBuffer]);
    }
  }
}

function abortError(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) return signal.reason;
  const error = new Error("PDF parsing was aborted");
  error.name = "AbortError";
  return error;
}

/** Copy bytes into shared memory once so all chunks of a parse can reuse them. */
export function toSharedBytes(bytes: Uint8Array): Uint8Array {
  if (bytes.buffer instanceof SharedArrayBuffer) return bytes;
  const shared = new Uint8Array(new SharedArrayBuffer(bytes.byteLength));
  shared.set(bytes);
  return shared;
}

/**
 * Parse the given 1-based pages of a PDF on a pooled worker thread.
 * Pass bytes from `toSharedBytes` to avoid a copy per chunk.
 * `maxWorkers` lets the pool grow to serve a caller's requested concurrency.
 * Jobs still queued when `signal` aborts are dropped without running.
 */
export function runChunk(
  bytes: Uint8Array,
  pages: number[],
  maxWorkers: number = DEFAULT_POOL_SIZE,
  signal?: AbortSignal,
): Promise<ParsedPage[]> {
  poolLimit = Math.max(poolLimit, maxWorkers);
  return new Promise((resolve, reject) => {
    // Non-shared buffers get a private copy: it is transferred (detached).
    const jobBytes = bytes.buffer instanceof SharedArrayBuffer ? bytes : bytes.slice();
    queue.push({ id: nextId++, bytes: jobBytes, pages, signal, resolve, reject });
    pump();
  });
}

/** Terminate all pooled workers. In-flight jobs are rejected. */
export function shutdownPool(): void {
  for (const slot of slots.splice(0)) {
    slot.job?.reject(new Error("PDF worker pool shut down"));
    slot.worker.terminate();
  }
  for (const job of queue.splice(0)) job.reject(new Error("PDF worker pool shut down"));
}

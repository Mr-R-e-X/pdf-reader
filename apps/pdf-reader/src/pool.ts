import { availableParallelism, cpus } from "node:os";
import { Worker as NodeWorker } from "node:worker_threads";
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

/**
 * The bits of a worker thread the pool uses, the same under Bun (web
 * `Worker`, which also has ref/unref) and Node/Electron (`worker_threads`).
 */
type PoolWorker = {
  post(message: ChunkRequest, transfer?: ArrayBuffer[]): void;
  onMessage(handler: (response: ChunkResponse) => void): void;
  onError(handler: (message: string) => void): void;
  ref(): void;
  unref(): void;
  terminate(): void;
};

type Slot = { worker: PoolWorker; job: Job | null };

let workerUrl: URL = new URL("./worker.ts", import.meta.url);

/**
 * Where the worker script lives. Bundlers move it (an app may ship it as
 * `parser-worker.js`); set this before the first parse.
 */
export function setParserWorkerUrl(url: URL | string): void {
  workerUrl = url instanceof URL ? url : new URL(url, import.meta.url);
}

/** Running in a browser (the phone app's parser page) rather than Node or Bun. */
const isBrowser =
  typeof (globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node !==
  "string";

/**
 * Bun has a fast web `Worker`, and so do browsers; plain Node (and Electron)
 * only has `worker_threads`.
 */
const useWebWorker = ("Bun" in globalThis || isBrowser) && typeof globalThis.Worker === "function";

/**
 * SharedArrayBuffer exists in browsers only on cross-origin isolated pages
 * (the phone's parser page sends COOP/COEP); elsewhere chunks get copies.
 */
const canShare =
  typeof SharedArrayBuffer === "function" &&
  (!isBrowser || (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true);

function isShared(buffer: ArrayBufferLike): boolean {
  return typeof SharedArrayBuffer === "function" && buffer instanceof SharedArrayBuffer;
}

type NodeThread = {
  postMessage(message: unknown, transfer?: ArrayBuffer[]): void;
  on(event: "message", handler: (response: ChunkResponse) => void): void;
  on(event: "error", handler: (error: Error) => void): void;
  on(event: "exit", handler: (code: number) => void): void;
  ref(): void;
  unref(): void;
  terminate(): Promise<number>;
};

function createWorker(): PoolWorker {
  if (useWebWorker) {
    const worker = new Worker(workerUrl, { type: "module" }) as Worker & {
      ref?: () => void;
      unref?: () => void;
    };
    return {
      post: (message, transfer = []) => worker.postMessage(message, transfer),
      onMessage: (handler) => {
        worker.onmessage = (event: MessageEvent<ChunkResponse>) => handler(event.data);
      },
      onError: (handler) => {
        worker.onerror = (event: ErrorEvent) => handler(event.message);
      },
      // Bun only: browsers have no event loop to keep alive.
      ref: () => worker.ref?.(),
      unref: () => worker.unref?.(),
      terminate: () => worker.terminate(),
    };
  }
  // Bun's types describe worker_threads' Worker as a web Worker; at runtime
  // under Node it is an EventEmitter.
  const worker = new NodeWorker(workerUrl) as unknown as NodeThread;
  return {
    post: (message, transfer = []) => worker.postMessage(message, transfer),
    onMessage: (handler) => worker.on("message", handler),
    onError: (handler) => {
      worker.on("error", (error) => handler(error.message));
      worker.on("exit", (code) => {
        if (code !== 0) handler(`exited with code ${code}`);
      });
    },
    ref: () => worker.ref(),
    unref: () => worker.unref(),
    terminate: () => void worker.terminate(),
  };
}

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
  const worker = createWorker();
  const slot: Slot = { worker, job: null };

  worker.onMessage((response) => {
    const job = slot.job;
    if (!job || job.id !== response.id) return;
    slot.job = null;
    worker.unref();
    if ("error" in response) job.reject(toError(response.error));
    else job.resolve(JSON.parse(response.pagesJson) as ParsedPage[]);
    pump();
  });

  worker.onError((message) => {
    // A crashed worker can't be trusted: fail its job and replace it.
    const job = slot.job;
    slot.job = null;
    worker.terminate();
    const index = slots.indexOf(slot);
    if (index === -1) return; // already replaced (or shut down)
    slots.splice(index, 1);
    job?.reject(new Error(`PDF worker crashed: ${message}`));
    pump();
  });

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
    if (isShared(job.bytes.buffer)) {
      // Shared memory: every worker reads the same bytes, nothing is copied.
      slot.worker.post(request);
    } else {
      // Transfer the per-chunk copy instead of cloning it again.
      slot.worker.post(request, [job.bytes.buffer as ArrayBuffer]);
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
  if (isShared(bytes.buffer) || !canShare) return bytes;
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
    const jobBytes = isShared(bytes.buffer) ? bytes : bytes.slice();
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

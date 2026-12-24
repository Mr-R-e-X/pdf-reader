import { fork, type ChildProcess } from "node:child_process";
import type { Db } from "../core/db.ts";
import { markFailed, PROCESSING_FAILED } from "../core/process-upload.ts";
import type { ParserEvent, ParserRequest } from "../parser/index.ts";

type ChildEvents = {
  on(event: "message", listener: (message: ParserEvent) => void): void;
  on(event: "exit", listener: (code: number | null, signal: string | null) => void): void;
};

/** Crashes in a row (with nothing parsed in between) before giving up on the queue. */
const MAX_CRASHES = 3;

/**
 * Runs the PDF parser in a child process (started on first use, restarted
 * after a crash), so a large book never stalls the window.
 *
 * It is a plain Node process (Electron's binary with ELECTRON_RUN_AS_NODE),
 * not a utility process: pdf.js only sets itself up for Node (DOMMatrix,
 * canvas, fonts) when the process doesn't look like part of Electron.
 *
 * If it crashes mid-parse, that PDF is marked failed so it can't crash it
 * again; the rest of the queue goes to the new process.
 */
export function createParserHost({
  db,
  dbPath,
  script,
}: {
  db: Db;
  dbPath: string;
  script: string;
}) {
  let child: ChildProcess | null = null;
  /** Sent and not finished, in order. */
  const waiting = new Map<string, ParserRequest>();
  let current: string | null = null;
  let crashes = 0;
  let stopping = false;

  function start(): ChildProcess {
    const proc = fork(script, [dbPath], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["ignore", "inherit", "inherit", "ipc"],
      serialization: "advanced",
    });
    // Bun's types leave EventEmitter methods off ChildProcess; Electron's Node has them.
    const events = proc as unknown as ChildEvents;
    events.on("message", (event: ParserEvent) => {
      if (event.type === "started") current = event.id;
      if (event.type === "finished") {
        crashes = 0;
        waiting.delete(event.id);
        if (current === event.id) current = null;
      }
    });
    events.on("exit", (code: number | null, signal: string | null) => {
      if (child === proc) child = null;
      if (stopping) return;
      crashes++;
      console.error(`[parser] exited (code ${code}, signal ${signal})`);
      if (current) {
        markFailed(db, current, PROCESSING_FAILED);
        waiting.delete(current);
        current = null;
      }
      if (crashes >= MAX_CRASHES) {
        // It can't even start: fail what's queued instead of looping.
        for (const id of waiting.keys()) markFailed(db, id, PROCESSING_FAILED);
        waiting.clear();
        crashes = 0;
        return;
      }
      for (const job of waiting.values()) ensure().send(job);
    });
    return proc;
  }

  function ensure(): ChildProcess {
    child ??= start();
    return child;
  }

  return {
    enqueue(id: string, path: string) {
      const job: ParserRequest = { type: "parse", id, path };
      waiting.set(id, job);
      ensure().send(job);
    },
    stop() {
      stopping = true;
      waiting.clear();
      child?.kill();
      child = null;
    },
  };
}

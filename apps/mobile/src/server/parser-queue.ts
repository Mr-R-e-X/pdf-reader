/**
 * Uploads waiting for the parser page (a hidden WebView, see parser/). The
 * page long-polls `next()`; a parse that never reports back (the WebView
 * crashed on a huge book) is retried once, then marked failed.
 */
export function createParserQueue({ onGiveUp }: { onGiveUp: (id: string) => void }) {
  const queue: string[] = [];
  const attempts = new Map<string, number>();
  let current: string | null = null;
  let waiter: ((id: string | null) => void) | null = null;

  function take(): string | null {
    const id = queue.shift() ?? null;
    if (id) {
      current = id;
      attempts.set(id, (attempts.get(id) ?? 0) + 1);
    }
    return id;
  }

  return {
    enqueue(id: string) {
      if (queue.includes(id) || current === id) return;
      queue.push(id);
      if (waiter) {
        const resolve = waiter;
        waiter = null;
        resolve(take());
      }
    },
    /** The next upload to parse, or null after `waitMs` with nothing to do. */
    next(waitMs: number): Promise<string | null> {
      const id = take();
      if (id) return Promise.resolve(id);
      waiter?.(null);
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (waiter === wrapped) waiter = null;
          resolve(null);
        }, waitMs);
        const wrapped = (value: string | null) => {
          clearTimeout(timer);
          resolve(value);
        };
        waiter = wrapped;
      });
    },
    finished(id: string) {
      if (current === id) current = null;
      attempts.delete(id);
    },
    /** The parser page died mid-parse: try its upload again, or give up on it. */
    crashed() {
      const id = current;
      current = null;
      if (!id) return;
      if ((attempts.get(id) ?? 0) >= 2) {
        attempts.delete(id);
        onGiveUp(id);
      } else {
        queue.unshift(id);
      }
    },
    get current() {
      return current;
    },
  };
}

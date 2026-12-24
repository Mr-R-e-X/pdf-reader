// node:os for the browser bundle: only what pool.ts asks for.
export function availableParallelism(): number {
  return navigator.hardwareConcurrency || 2;
}
export function cpus(): unknown[] {
  return [];
}

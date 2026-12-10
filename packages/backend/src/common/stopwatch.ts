// stopwatch.ts — milliseconds per stage of a compile, the `times` record of every backend's result. A front end laps
// its own stages (apps/wasm's decode and translate) into the same record before it hands the module on.

export const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** milliseconds per stage, and a lap timer */
export function stopwatch(times: Record<string, number>): (stage: string) => void {
  let t0 = now();
  return k => {
    const t = now();
    times[k] = (times[k] ?? 0) + t - t0;
    t0 = t;
  };
}

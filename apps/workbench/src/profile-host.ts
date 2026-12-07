// profile-host.ts — what the runner workers do for a program compiled with profiling (CTK-028; the compile's
// `profile`, mid's instrument/profile.ts): give it the clock it imports (ctk_profile.clock) and copy its counters out of
// its memory for the page, which reads them (@go-go-golems/ctk-mid/profile's readProfile) into the Profile view.

/** ctk_profile.clock: nanoseconds, from performance.now() (5-100 µs steps in a browser, coarser without isolation) */
export const profileClock = (): number => performance.now() * 1e6;

/** the counters' bytes, copied out of memory; null when the program has none */
export function counters(mem: WebAssembly.Memory | undefined, layout: { base: number; bytes: number } | undefined): Uint8Array | null {
  if (!mem || !layout || mem.buffer.byteLength < layout.base + layout.bytes) return null;
  return new Uint8Array(mem.buffer.slice(layout.base, layout.base + layout.bytes));
}

// profile.ts — what an engine does for a program compiled with -fprofile (CTK-028; mid's instrument/profile.ts): give
// it the clock it imports in the timed mode (`ctk_profile.clock() -> f64`, nanoseconds) and read the counters from its
// memory when the run ends. The interpreter (interp.ts), apps/c's emulator (src/run/rv32emu.ts) and its test host use it
// in this process; the native WASI host (src/native/wasi-host.c) has the clock itself and writes the counters' bytes to
// a file (--profile-out), which apps/c's CLI reads with readProfile; the browser (the workbench's runners) does the
// same through WebAssembly's JS API. Node-free.

import { readProfile } from '@go-go-golems/ctk-mid/profile';
import type { FuncType, Profile, ProfileLayout } from '@go-go-golems/ctk-mid';

export type { Profile, ProfileLayout } from '@go-go-golems/ctk-mid';

/** the clock's import, as the engines' resolvers take host functions */
export const PROFILE_CLOCK_TYPE: FuncType = { params: [], results: ['f64'] };

/** nanoseconds since an arbitrary point, from performance.now() (its resolution: about a microsecond in node,
 * 5-100 µs in a browser) */
export const profileClockNs = (): number => Math.round(performance.now() * 1e6);

const bits = new DataView(new ArrayBuffer(8));
/** the host functions of module `ctk_profile`, by name, as the interpreter and the emulator take them (an f64 as its
 * bits, a BigInt) */
export const profileFuncs: Record<string, { type: FuncType; f: (a: unknown[]) => unknown[] }> = {
  clock: {
    type: PROFILE_CLOCK_TYPE,
    f: () => {
      bits.setFloat64(0, profileClockNs(), true);
      return [bits.getBigUint64(0, true)];
    },
  },
};

/** the profile in a run's memory (all of memory 0, from address 0) */
export function profileOf(layout: ProfileLayout, memory: Uint8Array): Profile {
  if (memory.length < layout.base + layout.bytes) throw new Error(`profile: memory is ${memory.length} bytes, the counters end at ${layout.base + layout.bytes}`);
  return readProfile(layout, memory.subarray(layout.base, layout.base + layout.bytes));
}

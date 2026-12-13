// interp.ts — the interpreter engine: runWasi instantiates a WASI command (a lowered program) on this app's
// interpreter (mid's eval) with the host of wasi-host.ts and calls its `_start`. Node-free. (A freestanding program
// runs on the same interpreter with apps/c's test-host.ts functions instead.)

import { Trap } from '@go-go-golems/ctk-mid';
import { hostFunc, instantiate } from '../runtime.ts';
import type { Extern } from '../runtime.ts';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import { TRAP_EXIT, WasiExit, wasiHost, commandOutput } from './wasi-host.ts';
import { profileFuncs, profileOf } from './profile.ts';
import type { WasiOptions, WasiResult } from './wasi-host.ts';

/** run a WASI command (a module exporting `_start`) on the interpreter */
export function runWasi(prog: MidProgram, opts: WasiOptions = {}): WasiResult {
  const output = commandOutput(opts.write);
  const host = wasiHost({ ...opts, write: output.write });
  const inst = instantiate(prog, (module: string, name: string): Extern | undefined => {
    const h = module === 'wasi_snapshot_preview1' ? host.funcs[name] : module === 'ctk_profile' && opts.profile ? profileFuncs[name] : undefined;
    return h ? { kind: 'func', value: hostFunc(h.type, h.f) } : undefined;
  });
  host.bind(inst);
  let code = 0;
  const profile = () => (opts.profile ? { profile: profileOf(opts.profile, host.memory()) } : {});
  try {
    inst.invoke('_start', []);
  } catch (x) {
    if (x instanceof WasiExit) code = x.code;
    else if (x instanceof Trap) {
      const msg = `wasm trap: ${x.message}\n`;
      output.write(2, new TextEncoder().encode(msg));
      return { code: TRAP_EXIT, trap: x.message, ...output.bytes(), ...profile() };
    } else throw x;
  }
  return { code, ...output.bytes(), ...profile() };
}

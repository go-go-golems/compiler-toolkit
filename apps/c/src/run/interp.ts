// interp.ts — the interpreter engine: runWasi instantiates a WASI command (a lowered program) on apps/wasm's
// interpreter (mid's eval) with the host of wasi-host.ts and calls its `_start`. Node-free. (A freestanding program
// runs on the same interpreter with test-host.ts's functions instead.)

import { hostFunc, instantiate } from '@go-go-golems/ctk-wasm';
import type { MidProgram } from '../lower/lower.ts';
import { Trap } from '@go-go-golems/ctk-mid';
import type { Extern } from '@go-go-golems/ctk-wasm';
import { TRAP_EXIT, WasiExit, wasiHost } from './wasi-host.ts';
import { profileFuncs, profileOf } from './profile.ts';
import type { WasiOptions, WasiResult } from './wasi-host.ts';

/** run a WASI command (a module exporting `_start`) on apps/wasm's interpreter */
export function runWasi(prog: MidProgram, opts: WasiOptions = {}): WasiResult {
  let stdout = '';
  let stderr = '';
  const latin1 = (b: Uint8Array) => {
    let s = '';
    for (const c of b) s += String.fromCharCode(c);
    return s;
  };
  const host = wasiHost({
    ...opts,
    write:
      opts.write ??
      ((fd, b) => {
        if (fd === 1) stdout += latin1(b);
        else stderr += latin1(b);
      }),
  });
  const c = { module: prog.module, ir: prog.ir, features: prog.features };
  const inst = instantiate(c, (module: string, name: string): Extern | undefined => {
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
      if (opts.write) opts.write(2, new TextEncoder().encode(msg));
      else stderr += msg;
      return { code: TRAP_EXIT, trap: x.message, stdout, stderr, ...profile() };
    } else throw x;
  }
  return { code, stdout, stderr, ...profile() };
}

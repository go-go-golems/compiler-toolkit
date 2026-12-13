// Run a WASI command with the host's WebAssembly implementation.
import { TRAP_EXIT, WasiExit, commandOutput, jsImports, wasiHost } from './wasi-host.ts';
import type { WasiOptions, WasiResult } from './wasi-host.ts';
import { profileClockNs, profileOf } from './profile.ts';

interface WebAssemblyHost {
  Module: new (bytes: Uint8Array) => object;
  Instance: new (module: object, imports: object) => { exports: Record<string, unknown> };
  RuntimeError: new () => Error;
}

/** Instantiate a closed module or supply the imports of a command explicitly. */
export function instantiateWeb(bytes: Uint8Array, imports: object = {}) {
  const W = (globalThis as unknown as { WebAssembly: WebAssemblyHost }).WebAssembly;
  return new W.Instance(new W.Module(bytes), imports);
}

export function runWebAssembly(bytes: Uint8Array, opts: WasiOptions = {}): WasiResult {
  const W = (globalThis as unknown as { WebAssembly: WebAssemblyHost }).WebAssembly;
  const output = commandOutput(opts.write);
  const host = wasiHost({ ...opts, write: output.write });
  const inst = instantiateWeb(bytes, {
    wasi_snapshot_preview1: jsImports(host),
    ...(opts.profile ? { ctk_profile: { clock: profileClockNs } } : {}),
  });
  const memory = inst.exports.memory as { buffer: ArrayBuffer } | undefined;
  if (!memory) throw new Error('WebAssembly: the module exports no memory');
  host.bindBytes(() => new Uint8Array(memory.buffer));
  const profile = () => opts.profile ? { profile: profileOf(opts.profile, host.memory()) } : {};
  try {
    (inst.exports._start as () => void)();
  } catch (x) {
    if (x instanceof WasiExit) return { code: x.code, ...output.bytes(), ...profile() };
    if (!(x instanceof W.RuntimeError)) throw x;
    output.write(2, new TextEncoder().encode(`wasm trap: ${x.message}\n`));
    return { code: TRAP_EXIT, trap: x.message, ...output.bytes(), ...profile() };
  }
  return { code: 0, ...output.bytes(), ...profile() };
}

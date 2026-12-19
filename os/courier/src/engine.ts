// engine.ts — what can run a guest: anything that calls exports and shows memory.
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import type { NativeInstance } from '@go-go-golems/ctk-run/instance';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import type { MidProgram } from '@go-go-golems/ctk-mid';

export type Engine = Pick<NativeInstance, 'invoke' | 'snapshot' | 'close'>;
/** starts a program: its memory and globals are fresh */
export type Open = (program: MidProgram) => Engine;

/** code of this machine, in a process of its own (Linux on x86-64 or AArch64, with a C compiler) */
export const native: Open = program => nativeInstance(program);

/** the host's WebAssembly engine */
export const web: Open = program => {
  const { exports } = instantiateWeb(wasmBinary(program));
  return {
    invoke: (name: string, args: readonly unknown[]) => {
      const r = (exports[name] as (...args: unknown[]) => unknown)(...args);
      return (r === undefined ? [] : Array.isArray(r) ? r : [r]) as never;
    },
    snapshot: (offset, length) => new DataView((exports.memory as { buffer: ArrayBuffer }).buffer.slice(offset, offset + length)),
    close: () => {},
  };
};

export const engines: Readonly<Record<string, Open>> = { native, web };

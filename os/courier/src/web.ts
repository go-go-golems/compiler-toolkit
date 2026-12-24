import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import type { Open } from './engine.ts';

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

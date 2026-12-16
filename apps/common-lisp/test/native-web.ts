import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import type { NativeLink } from '../src/index.ts';

/** Exercise the identical Mid module on an independent execution engine.
 * This test adapter copies each function's exact static frame extent. */
export const web: NativeLink = (program, words) => {
  const binary = wasmBinary(program);
  const { exports } = instantiateWeb(binary);
  const memory = new BigInt64Array((exports.memory as { buffer: ArrayBuffer }).buffer);
  return {
    bytes: binary.length,
    invoke(index, data) {
      const lanes = words[index];
      memory.set(data.subarray(0, lanes));
      (exports['fn' + index] as () => void)();
      data.set(memory.subarray(0, lanes));
    },
    close() {},
  };
};

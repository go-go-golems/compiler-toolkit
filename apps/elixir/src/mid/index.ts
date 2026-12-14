import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiate } from '@go-go-golems/ctk-run';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { session } from './session.ts';
import type { Lowered } from './lower.ts';

export { compiler, lower } from './lower.ts';
export type { Lowered, LowerOptions } from './lower.ts';
export type { HeapOptions } from './heap.ts';

export function midSession(compiled: Lowered) {
  const instance = instantiate(compiled.program);
  return session(compiled, (name, ...args) => instance.invoke(name, args)[0] as number);
}

export function wasmSession(compiled: Lowered) {
  const { exports } = instantiateWeb(wasmBinary(compiled.program));
  return session(compiled, (name, ...args) => (exports[name] as (...xs: number[]) => number)(...args));
}

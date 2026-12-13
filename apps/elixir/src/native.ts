import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import type { Lowered } from './mid/lower.ts';
import { session } from './mid/session.ts';

/** Holds the compiled module open between calls. Close it in a finally block. */
export function nativeSession(compiled: Lowered) {
  const instance = nativeInstance(compiled.program);
  return {
    ...session(compiled, (name, ...args) =>
      instance.invoke(name, args, { params: args.map(() => 'i32'), results: ['i32'] })[0]),
    close: () => instance.close(),
  };
}

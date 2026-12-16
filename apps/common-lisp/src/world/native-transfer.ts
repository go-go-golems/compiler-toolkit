import type { Activation, Request } from './backend.ts';
import { needsService, type NativePoint, type NativeSites } from './native-abi.ts';

interface Transfer {
  readonly point: NativePoint;
  readonly immediate?: Request;
}

/** A resumption at a mandatory service has no direct work to do. The machine
 * already owns all the operands. A kernel attempt at entry and a guarded
 * lookup must still run even when the previous invocation failed its test. */
export function transfers({ program, functions }: NativeSites) {
  return functions.map(fn => {
    const code = program.functions[fn.id];
    const entries = new Map<number, Transfer>();
    for (const pc of fn.resumes) {
      const point = fn.points.get(pc)!;
      const immediate: Request | undefined =
        !(pc === 0 && fn.kernel) && needsService(fn, point, code.instructions[pc]) ?
          Object.freeze({ pc, invoked: false, steps: 0, fast: 0, misses: 0, kernel: 0, wordsIn: 0, wordsOut: 0 }) : undefined;
      entries.set(pc, { point, immediate });
    }
    return entries;
  });
}

export function transferAt(entries: ReadonlyMap<number, Transfer>, frame: Activation) {
  const entry = entries.get(frame.pc);
  if (!entry || entry.point.depth !== frame.stack.length || entry.point.active.length !== frame.slots.size)
    throw Error('inconsistent native resume point');
  return entry;
}

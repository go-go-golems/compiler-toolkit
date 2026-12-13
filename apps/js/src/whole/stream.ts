import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import { Mid } from '@go-go-golems/ctk-mid';
import type { MidIR, MidType, WasmModule } from '@go-go-golems/ctk-mid';
import { Ign } from '../ir.ts';
import type { Program } from '../program.ts';
import { functionNameOf } from '../program.ts';
import { ABORT } from '../rtq/globals.ts';
import { readsArguments, translateFunction } from '../translate.ts';
import { ROOT_STACK_OVERFLOW, keepRoots } from '../rtq/gc.ts';
import type { GcOptions } from '../rtq/gc.ts';
import { callName, jsName } from './abi.ts';
import { speculateWhole } from './plan.ts';
import { finishImage, installFeedback, removeDeadBlocks, wholeRuntime } from './runtime.ts';
import type { WholeLowering } from './lower.ts';
import { lowerWholeBody } from './lower.ts';

/**
 * Baseline source compilation. Declare every closure before translating any
 * body, so forward references only need an index. The shared image grows as
 * bodies introduce literals. Its final addresses and the GC layout are emitted
 * with the runtime after the last body. No profile or cross-body speculation.
 */
export function streamProgram(program: Program, start: (shell: WasmModule, ir: ModuleOf<MidIR>) => {
  emit(ir: ModuleOf<MidIR>): void;
  finish(shell: WasmModule): void;
}, report: (name: string, why: string) => void, gc?: GcOptions): void {
  const { m, image } = wholeRuntime(program.strict, { gc });
  const T = m.tagged;
  const params: MidType[] = [T, T, T, 'i32', 'i32'];
  const infos = new Map<string, number>();
  // The root pass needs the overflow function's index in every fragment.
  m.declare(ROOT_STACK_OVERFLOW, [], []);
  m.declare('_start', [], []);
  m.exported = n => n === '_start';
  for (const f of program.functions.values()) {
    const name = callName(f.id);
    m.declare(name, params, [T]);
    const flags = (program.strict ? 1 : 0) | (readsArguments(f) ? 2 : 0);
    infos.set(f.id, image.sharedFunctionInfo(functionNameOf(f.name), f.parameterCount - 1, flags, m.tableIndex(name)));
  }
  const sfiOf = (target: string) => {
    const s = infos.get(target);
    if (s !== undefined) return s;
    const missing = image.sharedFunctionInfo(jsName(target), 0, 4, m.tableIndex('NoIRStub'));
    infos.set(target, missing);
    return missing;
  };
  const w: WholeLowering = {
    sfiOf, image, selections: {}, fns: new Map(), forced: null, guards: { n: 0 },
    counters: null, stateIndex: new Map(), ic: installFeedback(image, 0, 0), icAt: new Map(),
    ics: false, cellsOf: new Map(), sets: new Map(),
  };
  const { module: shell, ir } = m.describe();
  const writer = start(shell, ir);
  const emitted = new Set<string>();
  for (const f of program.functions.values()) {
    const ign = Ign.module();
    ign.meta.strict = program.strict;
    translateFunction(ign, f, program);
    const { tjs, rejected } = speculateWhole(ign, { types: false, ics: false });
    const reason = rejected.get(f.id);
    if (reason) {
      if (f === program.root) throw new Error(reason);
      report(f.id, reason);
      m.builtin(callName(f.id), params, [T], rt => rt.abort(ABORT.unsupported));
      continue;
    }
    const body = tjs.fn(f.id);
    const part = Mid.module();
    Object.assign(part.meta, ir.meta);
    const name = callName(f.id);
    m.builtin(name, params, [T], (rt, ...ps) => lowerWholeBody(rt, body, ps, w), part);
    removeDeadBlocks(part.fn(name));
    keepRoots(part, m, true);
    writer.emit(part);
    emitted.add(name);
  }
  finishImage(m, image, sfiOf(program.root.id), null);
  const final = m.finish(emitted);
  keepRoots(final.ir, m);
  writer.emit(final.ir);
  writer.finish(final.module);
}

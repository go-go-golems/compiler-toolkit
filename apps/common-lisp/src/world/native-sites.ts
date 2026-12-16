import type { Kernel, Lookup } from './kernel.ts';
import type { FrameLayout, NativeFlow, NativeSites, Specialize } from './native-abi.ts';
import { verifyNativeFlow } from './native-flow.ts';
import { frameLayout } from './native-frame.ts';
import { inlineOperator } from './native-arithmetic.ts';
import { planLoop, type LoopPlan } from './native-loop.ts';
import type { World } from './world.ts';

export function nativeSites(flow: NativeFlow, world: World, proof: Kernel | undefined, select: Specialize, lookup: Lookup): NativeSites {
  const { program } = flow;
  const functions = flow.functions.map(fn => {
    const { id } = fn, code = program.functions[id];
    const calls = new Map<number, string>();
    // Expose the analysis to author code without lending it the arithmetic
    // operations that the emitter will trust when it elides dynamic checks.
    const kernel = proof?.id === id && select({ kind: 'kernel', id, kernel: {
      ...proof, dependencies: proof.dependencies.slice(), operations: proof.operations.map(op => ({ ...op })),
    } }) ? proof : undefined;
    for (const pc of fn.points.keys()) {
      const op = code.instructions[pc];
      if (op.op !== 'call' || op.direct === undefined) continue;
      const operator = inlineOperator(world, op.direct, op.count);
      if (operator && select({ kind: 'call', id, pc, name: op.direct, arity: op.count, operator })) calls.set(pc, operator);
    }
    const candidate = !kernel && planLoop(program, fn, world, lookup);
    const plan = candidate && select({ kind: 'loop', id, ...candidate.summary }) ? candidate : undefined;
    const layout = frameLayout(code, fn, kernel, plan);
    return { ...fn, layout, calls, kernel, loop: plan?.summary };
  });
  return { program, functions };
}

function matches<K, V>(actual: ReadonlyMap<K, V> | undefined, expected: ReadonlyMap<K, V> | undefined) {
  if (!actual || !expected) return actual === expected;
  if (actual.size !== expected.size) return false;
  for (const [key, offset] of expected) if (actual.get(key) !== offset) return false;
  return true;
}

function compatible(a: FrameLayout, b: FrameLayout) {
  return a.words === b.words && matches(a.locals, b.locals) && matches(a.args, b.args) && matches(a.functions, b.functions)
    && matches(a.targets, b.targets)
    && a.packets.length === b.packets.length && b.packets.every(({ offset, capacity }, i) =>
      a.packets[i]?.offset === offset && a.packets[i].capacity === capacity);
}

/** Graph stages can be replaced between inspection and lowering. Revalidate
 * structure at that boundary without invoking a specialization policy twice. */
export function verifySites(sites: NativeSites, world: World, proof: Kernel | undefined, lookup: Lookup) {
  verifyNativeFlow(sites);
  const loops = new Map<number, LoopPlan>();
  for (const fn of sites.functions) {
    const code = sites.program.functions[fn.id];
    if (fn.kernel && (fn.kernel !== proof || proof.id !== fn.id)) throw Error('invalid native kernel proof');
    if (fn.loop) {
      const plan = !fn.kernel && planLoop(sites.program, fn, world, lookup);
      if (!plan || fn.loop.points !== plan.summary.points || fn.loop.calls !== plan.summary.calls ||
          fn.loop.helpers !== plan.summary.helpers || fn.loop.backEdges !== plan.summary.backEdges)
        throw Error('invalid native loop proof');
      loops.set(fn.id, plan);
    }
    if (!compatible(fn.layout, frameLayout(code, fn, fn.kernel, loops.get(fn.id))))
      throw Error('inconsistent native frame layout');
    for (const [pc, operator] of fn.calls) {
      const op = code.instructions[pc];
      if (!fn.points.has(pc) || op.op !== 'call' || op.direct === undefined ||
          inlineOperator(world, op.direct, op.count) !== operator) throw Error('invalid native call guard');
    }
  }
  return loops;
}

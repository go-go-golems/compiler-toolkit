// CTK-JS-038. One vector of already-evaluated arguments. A reservation
// represents a guarded append or the original push on a miss.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { MidIR, ModuleMeta, WasmModule } from '@go-go-golems/ctk-mid';

const Output = tk.ir('ssr-output').use(tk.frag.cfg)
  .op('push', { args: 3, effect: 'call' })
  .op('guard_and_reserve', { args: 2, effect: 'call' })
  .op('copy_args', { args: 2, effect: 'write' })
  .op('publish_length', { args: 1, effect: 'write' });

const batch = tk.pass('ssr-batch-push').rules(
  tk.rules('ssr-output', Output).rule('batch')
    .match('push(array, count, argv)')
    .to(({ array, count, argv }, b) => b.publish_length(b.copy_args(b.guard_and_reserve(array, count), argv))),
);

// The runtime helper implements exactly this ordered plan. SSA alone also
// accepts intervening effects, a duplicated write, or a swapped argument.
function verifyPlan(): void {
  const f = Output.module().fn('append', ['array', 'count', 'argv'], (b, a, n, p) => b.ret(b.push(a, n, p)));
  f.apply(batch).apply(tk.std.verifySSA);
  const ops = f.values();
  const [reserve, copy, publish, ret] = ops;
  if (ops.length !== 4 || reserve.kind !== 'guard_and_reserve' ||
      reserve.arg(0) !== f.params[0] || reserve.arg(1) !== f.params[1] ||
      copy.kind !== 'copy_args' || copy.arg(0) !== reserve || copy.arg(1) !== f.params[2] ||
      publish.kind !== 'publish_length' || publish.arg(0) !== copy ||
      ret.kind !== 'ret' || ret.args.length !== 1 || ret.arg(0) !== publish)
    throw new Error('ssr-output: expected one guarded reservation, argument copy and length publication');
}

/** Project the plan only at retained indirect entries of the original builtin.
 * Run after pruning. The helper's direct call must still use the ordinary body. */
export function selectOutput(ir: ModuleOf<MidIR>, shell: WasmModule): number {
  const { fnNames, funcTypes } = ir.meta as ModuleMeta;
  const push = fnNames.indexOf('ArrayPrototypePush');
  const slots = shell.elems.flatMap(e => e.init.flat()).filter(op => op.op === 'ref.func' && op.x === push);
  if (!slots.length) return 0;
  const target = fnNames.indexOf('SSROutputPush');
  const a = funcTypes[push], b = funcTypes[target];
  if (!a || !b || a.params.length !== 5 || a.results.length !== 1 ||
      a.params.join() !== b.params.join() || a.results.join() !== b.results.join())
    throw new Error('ssr-output: expected matching push signatures');
  verifyPlan();
  for (const slot of slots) slot.x = target;
  return slots.length;
}

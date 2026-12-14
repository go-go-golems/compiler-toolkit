// Feasibility probe for a second non-Mid word IR. Only pure unsigned word operations.
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';

const word = x => BigInt.asUintN(256, x);
const max = word(-1n);
const ir = tk.ir('word256').use(tk.frag.cfg)
  .op('const', { attrs: { value: 'any' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([x, y]) => word(x + y) })
  .op('mul', { args: 2, eval: ([x, y]) => word(x * y) })
  .op('div', { args: 2, eval: ([x, y]) => y === 0n ? 0n : x / y })
  .op('addmod', { args: 3, eval: ([x, y, m]) => m === 0n ? 0n : (x + y) % m })
  .op('mulmod', { args: 3, eval: ([x, y, m]) => m === 0n ? 0n : (x * y) % m });
const samples = [
  ['add', [max, 1n], 0n],
  ['mul', [max, max], 1n],
  ['div', [max, 0n], 0n],
  ['div', [max, 2n], (1n << 255n) - 1n],
  ['addmod', [max, 1n, 3n], 1n],
  ['mulmod', [max, 2n, 7n], 2n],
  ['addmod', [max, max, 0n], 0n],
  ['mulmod', [max, max, 0n], 0n],
];
const plan = tk.pipeline('word optimization', ir).step('fold', tk.std.fold).step('cleanup', tk.std.dce).seal();
const variant = plan.derive('keep unused constants').use(p => p.steps().get('cleanup').disable());
let before = 0, after = 0, reused = 0;
for (const [op, inputs, expected] of samples) {
  const m = ir.module();
  m.fn('expression', [], b => b.ret(b[op](...inputs.map(x => b.const(x)))));
  const session = tk.replay(m);
  const optimized = session.run(plan, { keep: 'all' });
  const replayed = session.run(variant);
  for (const mod of [m, optimized.module, replayed.module]) assert.equal(mod.run('expression', []), expected);
  assert.equal(optimized.module.fn('expression').values(op).length, 0);
  assert.equal(replayed.reused, 1);
  before += m.fn('expression').size;
  after += optimized.module.fn('expression').size;
  reused += replayed.reused;
}
console.log({ expressions: samples.length, before, after, reused });
console.log('Premature truncation of addmod and mulmod gives', word(max + 1n) % 3n, word(max * 2n) % 7n, 'instead of', 1n, 2n);

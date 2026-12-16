// An independent Run client. The application matcher owns the grammar,
// coverage proof and host oracle. This experiment lowers its Boolean graphs.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { match } from '@go-go-golems/ctk-match';
import { mid } from '@go-go-golems/ctk-mid';
import { linkWindows } from '@go-go-golems/ctk-run';
import { windowStore } from '@go-go-golems/ctk-run/window';

const classify = match.cases('classify')
  .inputs(match.bool, match.bool)
  .row('A', p => [p.true(), p.true()])
  .row('B', p => [p.any(), p.true()])
  .row('C', p => [p.any(), p.false()]);
const compiler = match.compiler(classify);
assert(compiler.get('coverage').exhaustive);
const programs = [match.strategies.leftmost, match.strategies.discriminating].map((policy, i) => {
  const program = compiler.set('strategy', policy).get('decision');
  // Distinct codomains make exchanging the two partitions observable.
  const sign = i ? -1n : 1n;
  const answers = { A: sign, B: sign * 2n, C: sign * 3n };
  const actions = Object.fromEntries(Object.entries(answers).map(([name, n]) => [name, () => n]));
  return { program, name: policy.name, answers, actions };
});
assert.equal(compiler.runs('coverage'), 1);

const input = [0n, 1n, 2n, 3n]; // packed pair, bit zero is the first subject
const result = 1 + input.length, width = result + 1;
const slot = i => ({ offset: 8 * i, align: 3 });
function module() {
  const p = mid.program({ mems: [{ limits: { min: 1, max: 1 } }],
    exports: [{ name: 'memory', kind: 'memory', index: 0 }] });
  for (const { program: { graph }, name, answers } of programs) {
    const fun = p.declare(name, [], []);
    p.exportFunction(name, fun);
    p.define(fun, b => {
      const zero = b['i32.const'](0);
      const offset = b['i32.wrap_i64'](b['i64.load'](zero, slot(0)));
      const base = b['i32.and'](offset, b['i32.const'](8 * (input.length - 1)));
      const word = b['i64.load'](base, slot(1));
      const blocks = graph.nodes.map((_, i) => b.block('node' + i));
      b.jump(blocks[graph.entry].to());
      graph.nodes.forEach((node, i) => {
        b.at(blocks[i]);
        if (node.kind === 'accept' && !node.bindings.length) {
          b['i64.store'](zero, b['i64.const'](answers[node.clause]), slot(result));
          b.ret();
          return;
        }
        if (node.kind !== 'switch' || node.path.length !== 1 || node.arms.some(([v]) => typeof v !== 'boolean'))
          throw Error('expected a Boolean decision without guards or projected bindings');
        const next = new Map(node.arms);
        const arm = value => blocks[next.get(value) ?? node.fallback].to();
        const bit = b['i64.and'](word, b['i64.const'](1n << BigInt(node.path[0])));
        b.br(b['i64.eqz'](bit), arm(false), arm(true));
      });
    });
  }
  return p.finish();
}

function check(handle, { program, actions }) {
  let tests = 0;
  for (const [i, bits] of input.entries()) {
    const match = program.run([!!(bits & 1n), !!(bits & 2n)], actions);
    assert(match.matched);
    tests += match.work.tests;
    const frame = new BigInt64Array([BigInt(8 * i), ...input, 0n]);
    handle.invoke(0, frame);
    assert.deepEqual([...frame], [BigInt(8 * i), ...input, match.value]);
  }
  return tests;
}

const path = mkdtempSync(join(tmpdir(), 'ctk-match-windows-'));
try {
  // A slot for each owner at PERF-03's largest measured library plus its digest.
  const store = windowStore(path, 'perf07-match', programs.length * (69616 + 32));
  const open = () => linkWindows(store.link, module(), programs.map(() => [width]));
  const cold = open(), warm = open();
  try {
    assert.equal(store.describe().published, 1);
    assert.equal(store.describe().hits, 1);
    const report = programs.map((entry, i) => {
      const tests = check(cold[i], entry);
      assert.equal(check(warm[i], entry), tests);
      return { name: entry.name, nodes: entry.program.graph.nodes.length, inputs: input.length, tests };
    });
    assert.throws(() => cold[0].invoke(1, new BigInt64Array(width)), /partition/);
    const evicted = store.evict();
    assert.equal(evicted, cold[0].bytes + 32);
    cold[0].close();
    warm[1].close();
    check(cold[1], programs[1]);
    check(warm[0], programs[0]);
    console.log('MATCH', JSON.stringify({ arch: process.arch, report, evicted }));
  } finally {
    for (const w of [...cold, ...warm]) w.close();
  }
} finally { rmSync(path, { recursive: true }); }

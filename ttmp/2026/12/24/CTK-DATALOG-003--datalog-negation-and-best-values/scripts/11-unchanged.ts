// Programs without `not`, `min` and `max`: the prototype beside apps/datalog. The same plans, reports, rows in the same
// order, and functions of the same operations. Left out: labels and jumps, because
// there are more blocks with only a jump, and constants, because a symbol has another word.
// From the repository root: node --conditions=ctk-source <this file> [seed] [programs]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { datalog as before } from '../../../../../../apps/datalog/src/index.ts';
import { open as openBefore, withMid as midBefore } from '../../../../../../apps/datalog/src/mid.ts';
import { random } from '../../../../../../apps/datalog/test/random.ts';
import { datalog as after } from './prototype/index.ts';
import { open as openAfter, withMid as midAfter } from './prototype/mid.ts';

const [seed = 1, programs = 300] = process.argv.slice(2).map(Number), r = random(seed), done = { programs: 0, functions: 0, 'with other operations': new Set<string>(), batches: 0, rows: 0, 'Wasm bytes before': 0, 'and after': 0 };
// what a plan says, without the fields that are new
const NEW = new Set(['negated', 'improves', 'absent', 'passes', 'sum', 'best']);
const plain = (x: unknown) => JSON.stringify(x, (key, v) => NEW.has(key) ? undefined : typeof v === 'bigint' ? `${v}n` : v);
const inputs = (s: any) => { s.input('e', 2).input('f', 1).input('g', 3); };
function check(source: string, declare: (s: any) => void, name: string) {
  const a = midBefore(before.compiler(source, declare), { rows: 64 }).set('strategy', (before.strategies as any)[name]), b = midAfter(after.compiler(source, declare), { rows: 64 }).set('strategy', (after.strategies as any)[name]);
  assert.equal(plain(b.get('program')), plain(a.get('program')), source);
  // A relation has eight globals where it had four. The first four are the same marks.
  const mark = (n: number) => (n >> 3) * 4 + (n & 7), old = (text: string) => text.replace(/global=(\d+)/g, (_, n) => 'global=' + mark(n)).replace(/(global\.set %\d+, )(\d+)/g, (_, set, n) => set + mark(n));
  const operations = (text: string) => text.split('\n').filter(l => l.startsWith('    ') && !l.startsWith('    jump')).map(l => l.replace(/%\d+/g, '%').replace(/^(    br %|.*i32\.const).*/, '$1')).sort().join('\n');
  const [x, y] = [a, b].map(g => new Map([...(g.get("mid") as any).program.ir.fns].map((f: any) => [f.name, String(f)] as [string, string])));
  assert.deepEqual([...y.keys()].filter(n => !['fault', 'word'].includes(n)).sort(), [...x.keys()].sort());
  for (const [n, text] of x) { done.functions++; if (operations(old(y.get(n)!)) !== operations(text)) done['with other operations'].add(n); }
  done['Wasm bytes before'] += wasmBinary((a.get('mid') as any).program).length; done['and after'] += wasmBinary((b.get('mid') as any).program).length;
  done.programs++;
  return [a, b] as const;
}
for (let i = 0; i < programs; i++) {
  const { source, constants } = r.program(), name = r.pick(['source', 'indexed', 'delta']), [a, b] = check(source, inputs, name), names = a.get('program').bound.predicates.map(p => p.name);
  const was = [before.open(a.get('program')), openBefore(a.get('mid'), { engine: 'mid' })] as const, is = [after.open(b.get('program')), openAfter(b.get('mid'), { engine: 'mid' })] as const;
  for (let k = 0; k < 4; k++) {
    if (k) { const batch = r.batch(constants); for (const d of [...was, ...is]) d.apply((e: any) => { for (const { name, row } of batch) e.insert(name, ...row); }); done.batches++; }
    assert.deepEqual(is[0].report, was[0].report, source);
    for (const n of names) for (const e of [0, 1] as const) {
      assert.deepEqual(is[e].relation(n).rows(), was[e].relation(n).rows());
      assert.deepEqual(is[e].changes(n), was[e].changes(n));
      done.rows += is[e].relation(n).size;
    }
  }
}
// the rules of apps/hm
const flow = /datalog\.compiler\(`([^`]*)`/.exec(readFileSync('apps/hm/examples/allocate.ts', 'utf8'));
const declared = [...readFileSync('apps/hm/examples/allocate.ts', 'utf8').matchAll(/\.input\('(\w+)', (\d)\)/g)];
for (const name of ['source', 'indexed', 'delta']) check(flow![1], s => { for (const [, n, k] of declared) s.input(n, Number(k)); }, name);
console.log(`seed ${seed}:`, done);

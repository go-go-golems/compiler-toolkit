import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { hm } from '@go-go-golems/ctk-hm';
import { withSlots } from '../examples/allocate.ts';

test('compose every pair of type-preserving contexts around boundary and ordinary integers', () => {
  // Each context has an independent mathematical oracle. Two layers exhaust
  // all ordered context pairs, including names that shadow a prior binding.
  const contexts = [
    (s: string, v: number) => [`(let x = ${s} in x + x)`, (v+v)|0] as const,
    (s: string, v: number) => [`(let k = fun y -> ${s} in k false)`,v] as const,
    (s: string, v: number) => [`(if ${s} == 0 then 1 else -1)`,v === 0 ? 1 : -1] as const,
    (s: string, v: number) => [`(fst ((${s} + 1), false))`,(v+1)|0] as const,
    (s: string, v: number) => [`((fun f -> f ${s}) (fun x -> x + -1))`,(v-1)|0] as const,
    (s: string, v: number) => [`(let f = fun x -> x in snd (f true,f ${s}))`,v] as const,
  ];
  let evaluated = 0;
  for (const input of [-2147483648,-1,0,1,2147483647]) {
    for (const a of contexts) for (const b of contexts) {
      const [s,v] = a(String(input),input);
      const [source,expected] = b(s,v);
      const g = hm.compiler(source);
      assert.equal(hm.display(g.get('schemes').result),'Int',source);
      assert.equal(hm.run(g.get('closures')),expected,source);
      assert.equal(hm.run(withSlots(g).get('allocation').program),expected,source);
      evaluated++;
    }
  }
  assert.equal(evaluated,180);
});

test('solved use explanations are detached and do not request code', () => {
  const g = hm.compiler('let id = fun x -> x in id true');
  const descriptions = [...hm.occurrences(g.get('core')).values()].map(d => d.help({ revision: 7 }));
  assert.match(descriptions[1].summary,/Bool -> Bool/);
  assert.match(descriptions[1].detail!, /forall a. a -> a at revision 7/);
  assert.equal(g.runs('instances'),0);
  assert.deepEqual(JSON.parse(JSON.stringify(descriptions)),descriptions);
});

test('a missing abstraction is rejected even when all variable uses stay unchanged', () => {
  const c = hm.compiler('fun x -> x').get('core');
  assert.throws(() => hm.verify({ ...c, result: { variables: [], type: c.result.type } }),/missing Core quantifier/);
});

test('the CLI reads stdin and can inspect a polymorphic program without choosing an entry', context => {
  const example = execFileSync(process.execPath, ['--conditions=ctk-source','src/example.ts'], { encoding: 'utf8' });
  assert.match(example, /requests: 7, hits: 3, emitted: 4/);
  context.diagnostic(example.trim());
  const cli = (input: string, mode: string) => execFileSync(process.execPath,
    ['--conditions=ctk-source','src/cli.ts','-',mode], { input,encoding:'utf8' }).trim();
  assert.equal(cli('fun x -> x','type'),'forall a. a -> a');
  assert.equal(cli('(41 + 1,true)','run'),'[42,true]');
  assert.ok(JSON.parse(cli('fun x -> x','core')).uses);
});

test('an independently instantiated generalized alias can feed another program', () => {
  const alias = hm.compiler('let a = if true then (fun x -> x) else (fun x -> x) in (a,a)')
    .set('entry',hm.pair(hm.arrow(hm.int,hm.int),hm.arrow(hm.bool,hm.bool)));
  const values = hm.run(alias.get('closures'));
  assert.ok(Array.isArray(values));
  const use = hm.compiler('fun f -> f true').set('entry',hm.arrow(hm.arrow(hm.bool,hm.bool),hm.bool));
  assert.equal(hm.run(use.get('closures'),{args:[values[1]]}),true);
  assert.throws(() => hm.run(use.get('closures'),{args:[values[0]]}),/expected an argument/);
});

// The structurizer (ctk-backend/wasm) on random CFGs, with mid's interpreter as the oracle (design §5.4): a generator of
// functions whose blocks branch anywhere (so most CFGs of more than two blocks are irreducible), with arithmetic on
// block parameters and on values of dominating blocks, and a step counter that every cycle decrements, so every run
// ends. Each function runs on mid's interpreter as it is; then after makeReducible (node splitting, a dispatch, and the
// default), which must leave a reducible, verified function that computes the same; then emitted as Wasm, encoded,
// decoded, validated, translated back and run again, and run on node's own engine (V8), which must compute the same.
//
// CTK_RANDOM_CFGS sets how many graphs (default 300; `CTK_RANDOM_CFGS=5000` for a long run, which prints how many
// were reducible, split and dispatched).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import { Mid, typedParams, verifyMid } from '@go-go-golems/ctk-mid';
import { emitModule, encode, isReducible, makeReducible } from '@go-go-golems/ctk-backend/wasm';
import type { ReducibleOptions } from '@go-go-golems/ctk-backend/wasm';
import { compile } from '../src/compile.ts';
import { instantiate } from '@go-go-golems/ctk-run';
import { INPUTS, randomFunction, runAll, SHELL } from './random-cfg.ts';

type V = AnyValue;
type B = AnyBuilder & Record<string, any>;

const COUNT = Number(process.env['CTK_RANDOM_CFGS'] ?? 300);

test(`random CFGs: makeReducible keeps what the function computes (split, dispatch, auto), ${COUNT} graphs`, () => {
  let irreducible = 0;
  const done = { split: 0, dispatch: 0, auto: 0 };
  for (let seed = 1; seed <= COUNT; seed++) {
    const mod = randomFunction(seed);
    mod.apply(tk.std.verifySSA);
    mod.apply(verifyMid);
    const want = runAll(mod);
    if (isReducible(mod.fn('f'))) continue;
    irreducible++;
    for (const mode of ['split', 'dispatch', 'auto'] as const) {
      const m = mod.clone();
      const opts: ReducibleOptions = { mode };
      const st = makeReducible(m.fn('f'), opts);
      if (st.splits + st.dispatches) done[mode]++;
      assert.ok(isReducible(m.fn('f')), `seed ${seed} ${mode}: still irreducible`);
      m.apply(tk.std.verifySSA);
      m.apply(verifyMid);
      assert.deepEqual(runAll(m), want, `seed ${seed} ${mode}`);
    }
  }
  assert.ok(irreducible >= COUNT / 5, `only ${irreducible} of ${COUNT} graphs are irreducible`);
  assert.ok(done.split === irreducible && done.dispatch === irreducible && done.auto === irreducible);
});

/** node's own WebAssembly (V8), an engine and a validator not ours: the little this test uses */
const V8 = (globalThis as unknown as {
  WebAssembly: { instantiate(bytes: Uint8Array): Promise<{ instance: { exports: Record<string, (...a: number[]) => number> } }> };
}).WebAssembly;

test(`random CFGs: Wasm out of mid computes what mid computes (reducible and irreducible), on ours and on V8, ${COUNT} graphs`, async () => {
  const kinds = { reducible: 0, split: 0, dispatch: 0 };
  for (let seed = 1; seed <= COUNT; seed++) {
    const mod = randomFunction(seed);
    const want = runAll(mod);
    // every third irreducible graph through a dispatch, the others split
    const mode = seed % 3 === 0 ? 'dispatch' : 'auto';
    const { module, funcs } = emitModule(SHELL, mod.clone(), { reducible: { mode } });
    const st = funcs[0].stats.reducible;
    if (st.dispatches) kinds.dispatch++;
    else if (st.splits) kinds.split++;
    else kinds.reducible++;
    const bytes = encode(module);
    const inst = instantiate(compile(bytes));
    const got = INPUTS.map(args => inst.invoke('f', args));
    assert.deepEqual(got, want, `seed ${seed}`);
    const v8 = (await V8.instantiate(bytes)).instance.exports['f'];
    assert.deepEqual(INPUTS.map(args => [v8(...args)]), want, `seed ${seed} on V8`);
  }
  assert.ok(kinds.reducible > 0 && kinds.split > 0 && kinds.dispatch > 0, JSON.stringify(kinds));
  if (process.env["CTK_RANDOM_CFGS"]) console.log(JSON.stringify(kinds));
});

test('an irreducible loop: split within budget, dispatched over it', () => {
  // entry -> a or b; a <-> b (a cycle with two entries); a, b -> exit
  const make = () => {
    const mod = Mid.module();
    mod.fn('f', [null, null], (b0: any, x: V, n: V) => {
      const b = b0 as B;
      const fnv = b.fn;
      const [A, Bb, X] = ['a', 'b', 'exit'].map(nm => fnv.addBlock(nm));
      const [ax, an] = typedParams(b, A, ['i32', 'i32']);
      const [bx, bn] = typedParams(b, Bb, ['i32', 'i32']);
      const [r] = typedParams(b, X, ['i32']);
      b.br(b['i32.and'](x, b['i32.const'](1)), A.to(x, n), Bb.to(x, n));
      b.at(A);
      const a1 = b['i32.add'](ax, b['i32.const'](3));
      const an1 = b['i32.sub'](an, b['i32.const'](1));
      b.br(b['i32.gt_s'](an1, b['i32.const'](0)), Bb.to(a1, an1), X.to(a1));
      b.at(Bb);
      const b1 = b['i32.mul'](bx, b['i32.const'](5));
      const bn1 = b['i32.sub'](bn, b['i32.const'](1));
      b.br(b['i32.gt_s'](bn1, b['i32.const'](0)), A.to(b1, bn1), X.to(b1));
      b.at(X);
      b.ret(b['i32.xor'](r, x));
    });
    const f = mod.fn('f');
    f.meta.params = ['i32', 'i32'];
    f.meta.results = ['i32'];
    return mod;
  };
  const args = [[2, 5], [3, 5], [4, 1], [7, 9]];
  const want = args.map(a => make().run('f', a));
  const split = make();
  assert.ok(!isReducible(split.fn('f')));
  const s1 = makeReducible(split.fn('f'));
  assert.deepEqual([s1.splits, s1.dispatches, s1.copiedBlocks], [1, 0, 1]);
  assert.deepEqual(args.map(a => split.run('f', a)), want);
  const over = make();
  const s2 = makeReducible(over.fn('f'), { maxBlocks: 0 });
  assert.deepEqual([s2.splits, s2.dispatches], [0, 1]);
  over.apply(tk.std.verifySSA);
  over.apply(verifyMid);
  assert.deepEqual(args.map(a => over.run('f', a)), want);
});

test('blocks that all lead to each other, as a threaded interpreter has: split when few, a dispatch when many', () => {
  /** n handlers that end in a switch among all of them; the state goes from one to the next in one block parameter */
  const make = (n: number) => {
    const mod = Mid.module();
    mod.meta.funcTypes = mod.meta.types = [{ params: ['i32', 'i32'], results: ['i32'] }];
    mod.meta.globals = [];
    mod.fn('f', [null, null], (b0: any, x: V, steps: V) => {
      const b = b0 as B, one = b['i32.const'](1);
      const handlers = Array.from({ length: n }, (_, i) => b.block(`h${i}`)), exit = b.block('exit'), [r] = typedParams(b, exit, ['i32']);
      const states = handlers.map(h => typedParams(b, h, ['i32', 'i32']));
      const next = (s: V, left: V) => b.switch(b.select(b['i32.rem_u'](s, b['i32.const'](n)), b['i32.const'](-1), left), handlers.map((h, i) => [i, h.to(s, left)] as [number, any]), exit.to(s));
      next(x, steps);
      states.forEach(([s, left], i) => (b.at(handlers[i]), next(b['i32.add'](b['i32.mul'](s, b['i32.const'](2 * i + 3)), one), b['i32.sub'](left, one))));
      b.at(exit).ret(r);
    });
    Object.assign(mod.fn('f').meta, { index: 0, params: ['i32', 'i32'], results: ['i32'] });
    return mod;
  };
  for (const n of [3, 5, 8, 12, 40]) {
    const mod = make(n), args = [[1, 0], [5, 3], [-7, 20], [123456, 50]], want = args.map(a => mod.run('f', a));
    const st = makeReducible(mod.fn('f'));
    assert.deepEqual([st.dispatches, st.splits > 0], n < 8 ? [0, true] : [1, false], `${n} handlers`);
    assert.ok(st.copiedValues <= 4000, `${n} handlers: ${st.copiedValues} values`);
    // the handlers share the dispatch's slots: the label, and one state
    if (st.dispatches) assert.equal(mod.fn('f').blocks.find(b => b.name === 'dispatch')!.params.length, 1 + 2);
    mod.apply(tk.std.verifySSA);
    mod.apply(verifyMid);
    assert.ok(isReducible(mod.fn('f')));
    assert.deepEqual(args.map(a => mod.run('f', a)), want, `${n} handlers`);
  }
});

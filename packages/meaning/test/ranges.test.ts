// The ranges of whole functions: what branches and checks teach, loops, and soundness on random programs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid } from '@go-go-golems/ctk-mid';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { between, has, ranges, rangesOf, textRange } from '@go-go-golems/ctk-meaning';
import { random, sample } from '../src/compare.ts';
import { Dsp } from './dsp.ts';
import { randomMid } from './programs.ts';

test('a counted loop over samples', () => {
  const f = Dsp.module().fn('energy', ['gain'], (b, gain) => {
    const [head, body, exit] = ['head', 'body', 'exit'].map(n => b.block(n)), [i, s] = b.params(head, 2);
    b.jump(head.to(b.const(0), b.const(0)));
    b.at(head).br(b.lt(i, b.const(64)), body.to(), exit.to());
    b.at(body);
    const x = b.sample(i).named('x'), y = b.shr(b.mul(x, x), b.const(8)).named('y'), next = b.add(i, b.const(1)).named('next');
    b.jump(head.to(next, b.and(b.add(s, y), b.const(0xffff))));
    b.at(exit).ret(b.clamp(b.mul(s, gain), { lo: 0, hi: 255 }).named('r'));
  });
  const r = f.get(ranges), v = (name: string) => f.values().find(x => x.name === name)!, [i, s] = f.block('head').params;
  assert.deepEqual([i, s, v('x'), v('y'), v('next'), v('r')].map(x => textRange(r.of(x))), ['0..64', '0..65535', '-32768..32767', '0..4194304', '1..64', '0..255']);
  assert.equal(textRange(r.of(i, f.block('body'))), '0..63');
  assert.equal(textRange(r.of(i, f.block('exit'))), '64');
  assert.equal(f.get(ranges), r, 'cached for this revision');
});

test('a check teaches what follows it, a branch each side, and a value plus a constant follows', () => {
  const f = Dsp.module().fn('f', ['i', 'n'], (b, i, n) => {
    const four = b.add(i, b.const(4)).named('four'), [ok, no] = [b.block('ok'), b.block('no')];
    const j = b.index(four, 100).named('j');
    b.br(b.lt(i, n), ok.to(), no.to());
    b.at(ok).ret(b.shl(j, b.const(2)).named('r'));
    b.at(no).ret(j);
  });
  const r = rangesOf(f, { n: between(32, -10, 20) }), [i, n] = f.params, at = (v: AnyValue, name: string) => textRange(r.of(v, f.block(name)));
  const [four] = f.values('add'), [j] = f.values('index');
  assert.equal(textRange(r.of(i)), '-2147483648..2147483647');
  assert.equal(textRange(r.of(four, j)), '-2147483648..2147483647', 'before the check');
  assert.deepEqual([at(i, 'ok'), at(four, 'ok'), at(n, 'ok')], ['-4..19', '0..23', '-3..20']);
  assert.deepEqual([at(i, 'no'), at(n, 'no')], ['-4..95', '-10..20']);
  assert.equal(textRange(r.of(f.values('shl')[0])), '0..92 step 4');
});

test('what is made of constants is one number, also where ranges alone would leave some room', () => {
  // 8 % 7 is from 0 to 6 by the ranges of 8 and 7; `less - 8 % 7` once came out as `less` for that
  const p = mid.program(), h = p.declare('f', ['i32', 'i32'], ['i32']);
  p.define(h, (b, x, y) => b.ret(b['i32.sub'](b['i32.lt_s'](x, y), b['i32.rem_s'](b['i32.const'](8), b['i32.const'](7)))));
  const f = p.finish().ir.fn('f'), r = f.get(ranges), of = (kind: string) => textRange(r.of(f.values(kind as never)[0] as AnyValue));
  assert.deepEqual([of('i32.rem_s'), of('i32.sub')], ['1', '-1..0']);
});

test('code that cannot run is known, and a pass can use the ranges', () => {
  const mod = Dsp.module(), f = mod.fn('f', ['x'], (b, x) => {
    const [yes, no] = [b.block('yes'), b.block('no')], c = b.clamp(x, { lo: 0, hi: 10 });
    b.br(b.lt(c, b.const(20)), yes.to(), no.to());
    b.at(yes).ret(b.clamp(c, { lo: -5, hi: 50 }));
    b.at(no).ret(b.div(x, b.const(0)));
  });
  assert.deepEqual(['yes', 'no'].map(n => f.get(ranges).reaches(f.block(n))), [true, false]);
  const useless = tk.pass('useless-clamp').needs({ r: ranges }).each((v, { r }) => {
    if (!v.is('clamp')) return;
    const x = r.of(v.arg(0), v);
    if (x.smin >= v.attrs.lo && x.smax <= v.attrs.hi) v.replaceWith(v.arg(0));
  });
  mod.apply(useless);
  assert.deepEqual(f.values('clamp').map(v => v.attrs.hi), [10]);
});

test('random programs: every value that a run computes is in its range, where it is computed and where it is used', () => {
  const pick = random(4);
  let values = 0, narrower = 0;
  for (let n = 0; n < 500; n++) {
    const mod = randomMid(pick, { loops: n % 3 > 0, wide: n % 2 > 0 }), f = mod.fn('f'), r = f.get(ranges);
    const known = new Map((f.values() as AnyValue[]).map(v => [v, v.op.terminator ? null : r.of(v)])), used = new Map<AnyValue, [AnyValue, ReturnType<typeof r.of>][]>();
    for (const v of f.values() as AnyValue[]) used.set(v, v.args.map(a => [a, r.of(a, v)] as [AnyValue, ReturnType<typeof r.of>]));
    // run it with an interpreter of its own, which sees every value
    for (let k = 0; k < 6; k++) {
      const env = new Map<AnyValue, number | bigint>(f.params.map((p, i) => [p as AnyValue, sample(i < 2 ? 'i32' : 'i64', pick)]));
      let block = f.entry, fuel = 400;
      while (fuel-- > 0) {
        if (!r.reaches(block)) assert.fail(`${f}\n${block.name} is reached`);
        let passed: [AnyValue, number | bigint][] | undefined, to: typeof block | undefined;
        for (const v of block.values() as AnyValue[]) {
          for (const [a, range] of used.get(v)!)
            if (v.kind !== 'arg' && !has(range, env.get(a)!)) assert.fail(`${f}\n${a.ref} = ${env.get(a)} at ${v} is not in ${textRange(range)}`);
          if (v.op.terminator) {
            const taken = v.kind === 'jump' ? 0 : v.kind === 'br' ? (env.get(v.args[0]) ? 0 : 1) : -1;
            if (taken < 0) break;
            const edge = v.edges[taken];
            to = edge.block;
            passed = edge.args.map((a: AnyValue, i: number) => [edge.block.params[i], env.get(a)!]);
          } else if (v.kind !== 'arg') {
            try {
              env.set(v, v.op.spec.eval!(v.args.map(a => env.get(a)), v.attrs as never, {}));
            } catch {
              break; // a trap: the run ends here
            }
          }
          const range = known.get(v);
          if (range) {
            if (!has(range, env.get(v)!)) assert.fail(`${f}\n${v.ref} = ${env.get(v)} is not in ${textRange(range)}`);
            values++;
            if (range.umax - range.umin < 1n << 31n) narrower++;
          }
        }
        if (!to) break;
        for (const [p, x] of passed!) env.set(p, x);
        block = to;
      }
    }
  }
  assert.ok(values > 10_000 && narrower > values / 4, `${narrower} of ${values} values had a range that says something`);
});

// The checks of rules, lowerings and passes: what they say of right ones, of wrong ones, and of what they cannot settle.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { Mid, simplifyFunction } from '@go-go-golems/ctk-mid';
import { checkLowering, checkOps, checkPass, checkRules, means } from '@go-go-golems/ctk-meaning';
import { Dsp, makeDsp } from './dsp.ts';
import { randomMid } from './programs.ts';
import { random } from '../src/compare.ts';

const isPow2 = (c: number) => c > 0 && (c & (c - 1)) === 0;

test('rules that hold: identities, powers of two, conditions on constants and on what a variable is', () => {
  const ir = makeDsp().op('scaled', means({ args: 1, attrs: { by: 'i32', bits: 'int' } }, ({ i32, i64 }, [x], { by, bits }) =>
    i32.wrap_i64(i64.shr_s(i64.mul(i64.extend_i32_s(x), by), bits))));
  const rules = tk.rules('right', ir)
    .rule('add-zero').match('add(x, const 0)').to(({ x }) => x)
    .rule('add-self').match('add(x, x)').to(({ x }, b) => b.shl(x, b.const(1)))
    .rule('add-comm').match('add(x, y)').to(({ x, y }, b) => b.add(y, x))
    .rule('mul-pow2').match('mul(x, const c)').when(({ c }) => isPow2(c)).to(({ x, c }, b) => b.shl(x, b.const(Math.log2(c))))
    .rule('one-case').match('shl(shr(x, const a), const b)').when(({ a, b }) => a === 3 && b === 3).to(({ x }, b) => b.and(x, b.const(-8)))
    .rule('const-right').match('add(const c, x)').when(({ x }) => !x.is('const')).to(({ c, x }, b) => b.add(x, b.const(c)))
    .rule('not-less').match('sub(const 1, x)').when(({ x }) => x.is('lt')).to(({ x }, b) => b.lt(b.sub(x.arg(1), b.const(1)), x.arg(0)))
    .rule('clamp-clamp').match('c@clamp(clamp(x))').to(({ c, x }, b) => {
      const near = (n: number) => Math.max(c.lo, Math.min(n, c.hi));
      return b.clamp(x, { lo: near(c.arg(0).lo), hi: near(c.arg(0).hi) });
    })
    .rule('mul-zero').match('mul(_, const 0)').to((_, b) => b.const(0))
    .rule('mul-assoc').match('mul(mul(x, y), z)').to(({ x, y, z }, b) => b.mul(x, b.mul(y, z)))
    .rule('mul-add').match('mul(x, add(y, z))').to(({ x, y, z }, b) => b.add(b.mul(x, y), b.mul(x, z)))
    .rule('mul-neg').match('mul(sub(const 0, x), y)').to(({ x, y }, b) => b.sub(b.const(0), b.mul(x, y)))
    // a division as a product with a rounded 2^34 / d, as compilers write it, for two divisors
    .rule('div-3').match('div(x, const 3)').to(({ x }, b) => b.sub(b.scaled(x, { by: 1431655766, bits: 32 }), b.shr(x, b.const(31))))
    .rule('div-10').match('div(x, const 10)').to(({ x }, b) => b.sub(b.scaled(x, { by: 1717986919, bits: 34 }), b.shr(x, b.const(31))));
  const report = checkRules(rules);
  assert.deepEqual(report.open, []);
  // 1 - (a < b) is b - 1 < a, unless b - 1 wraps
  assert.deepEqual(report.wrong.map(r => [r.name, r.example!.gives]), [['not-less', ['1', '0']]]);
  assert.match(report.wrong[0].example!.input, /-2147483648/);
  assert.ok(checkRules(rules.without('not-less')).ok);
});

test('a wrong rule comes with a program, an input and both results', () => {
  const rules = tk.rules('narrow', Dsp)
    .rule('clamp-clamp').match('v@clamp(clamp(x))').to(({ x, v }, b) => b.clamp(x, { lo: Math.max(v.lo, v.arg(0).lo), hi: Math.min(v.hi, v.arg(0).hi) }))
    .rule('div-pow2').match('div(x, const c)').when(({ c }) => isPow2(c)).to(({ x, c }, b) => b.shr(x, b.const(Math.log2(c))))
    .rule('div-self').match('div(x, x)').to((_, b) => b.const(1));
  const report = checkRules(rules, { values: { 'clamp.lo': [0, 20], 'clamp.hi': [10, 30] } });
  assert.equal(String(report).replace(/ in \d+ of \d+ cases/g, ''), `narrow: 3 WRONG
  clamp-clamp: WRONG
    before  clamp(clamp(x, lo=20, hi=30), lo=0, hi=10)
    after   clamp(x, lo=20, hi=10)
    for x = 0: 10 before, 20 after
  div-pow2: WRONG
    before  div(x, 2)
    after   shr(x, 1)
    for x = -1: 0 before, -1 after
  div-self: WRONG
    before  div(x, x)
    after   1
    for x = 0: a trap before, 1 after`);
  assert.equal(report.ok, false);
});

test('what cannot be settled says why', () => {
  // the high half of a product, at once and from halves: the two are equal, and far from showing it
  const ir = makeDsp()
    .op('high', means({ args: 2 }, ({ i32, i64 }, [x, y]) => i32.wrap_i64(i64.shr_u(i64.mul(i64.extend_i32_u(x), i64.extend_i32_u(y)), 32))))
    .op('halves', means({ args: 2 }, ({ i32 }, [x, y]) => {
      const low = (v: any) => i32.and(v, 0xffff), high = (v: any) => i32.shr_u(v, 16);
      const a = i32.add(i32.mul(high(x), low(y)), high(i32.mul(low(x), low(y)))), b = i32.add(i32.mul(low(x), high(y)), low(a));
      return i32.add(i32.mul(high(x), high(y)), i32.add(high(a), high(b)));
    }));
  const rules = tk.rules('open', ir)
    .rule('never').match('add(x, y)').when(() => false).to(({ x }) => x)
    .rule('broken').match('add(x, y)').to(() => { throw new Error('no such luck'); })
    .rule('high').match('high(x, y)').to(({ x, y }, b) => b.halves(x, y))
    .rule('reads').match('sub(sample(x), sample(y))').to(({ x, y }, b) => b.sample(b.sub(x, y)));
  const { results } = checkRules(rules, { cases: 1, conflicts: 200 });
  assert.deepEqual(results.map(r => r.verdict), ['unknown', 'different', 'unknown', 'unknown']);
  assert.deepEqual(results.slice(0, 2).map(r => r.reason), ['no program was found that it applies to', 'it throws: no such luck']);
  assert.match(results[2].reason!, /no proof after 200 steps/);
  assert.match(results[3].reason!, /depends on sample|traps/);
});

test('attributes of any type: lists of their own, or values that are given', () => {
  const ir = makeDsp()
    .op('cmp', means({ args: 2, attrs: { how: 'str', negate: 'bool?' } }, ({ i32 }, [x, y], { how, negate }) => {
      const c = how === 'lt' ? i32.lt_s(x, y) : how === 'le' ? i32.le_s(x, y) : i32.eq(x, y);
      return negate ? i32.eqz(c) : c;
    }));
  const rules = tk.rules('cmp', ir)
    .rule('swap').match('v@cmp(x, y)').when(({ v }) => v.how !== 'eq').to(({ x, y, v }, b) => b.cmp(y, x, { how: v.how === 'lt' ? 'le' : 'lt', negate: !v.negate }));
  const values = { 'cmp.how': ['lt', 'le', 'eq'] };
  assert.equal(String(checkRules(rules, { values })), 'cmp: 1 right');
  const { verdict, reason } = checkRules(rules).results[0];
  assert.deepEqual([verdict, reason], ['unknown', "no values to try for cmp.how (str): give some in options.values['cmp.how']"]);
  // it is no obstacle to a rule about other ops
  assert.ok(checkRules(tk.rules('add', ir).rule('zero').match('add(x, const 0)').to(({ x }) => x)).ok);
});

test('an IR of expressions, without blocks', () => {
  const filter = tk.ir('filter')
    .op('const', means({ attrs: { n: 'i32' }, constant: true }, (_, __, { n }) => n))
    .op('and', means({ args: 2 }, ({ i32 }, [x, y]) => i32.and(x, y)))
    .op('not', means({ args: 1 }, ({ i32 }, [x]) => i32.eqz(x)))
    .op('ne', means({ args: 2 }, ({ i32 }, [x, y]) => i32.ne(x, y)));
  const rules = tk.rules('logic', filter)
    .rule('not-not').match('not(not(x))').to(({ x }) => x)
    .rule('not-not-ne').match('not(not(x))').when(({ x }) => x.is('ne')).to(({ x }) => x)
    .rule('and-false').match('and(const 0, _)').to((_, b) => b.const(0))
    .rule('and-true').match('and(x, const 1)').to(({ x }) => x);
  assert.deepEqual(checkRules(rules).results.map(r => [r.name, r.verdict, r.example?.before, r.example?.input]), [
    ['not-not', 'different', 'not(not(x))', 'x = -1'], ['not-not-ne', 'equal', undefined, undefined],
    ['and-false', 'equal', undefined, undefined], ['and-true', 'different', 'and(x, 1)', 'x = -1'],
  ]);
});

test('a lowering is checked case by case, and only the wrong case is blamed', () => {
  const lowering = tk.lower(Dsp, Mid, 'by hand')
    .op('const', (v, b) => b['i32.const'](v.value))
    .op('add', (v, b, [x, y]) => b['i32.add'](x, y))
    .op('mul', (v, b, [x, y]) => {
      const k = v.arg(1);
      return k.is('const') && isPow2(k.value) ? b['i32.shl'](x, b['i32.const'](Math.log2(k.value))) : b['i32.mul'](x, y);
    })
    .op('clamp', (v, b, [x]) => {
      const lo = b['i32.const'](v.lo), hi = b['i32.const'](v.hi), above = b.select(x, lo, b['i32.gt_s'](x, lo));
      return b.select(above, hi, b['i32.lt_u'](above, hi)); // unsigned: wrong for negative numbers
    })
    .op('shr', (v, b, [x, y]) => b['i32.shr_s'](x, v.arg(1).is('const') ? b['i32.const'](v.arg(1).attrs.value & 15) : y))
    .op('sample', (v, b, [x]) => b['i32.load16_s'](x, { offset: 0, align: 1 }));
  const { results } = checkLowering(lowering);
  assert.deepEqual(results.map(r => [r.name, r.verdict]), [
    ['const', 'equal'], ['add', 'equal'], ['mul', 'equal'], ['clamp', 'different'], ['shr', 'different'], ['sample', 'unknown'],
  ]);
  assert.equal(results[3].example!.gives.includes('-1'), true);
  assert.equal(results[4].example!.before, 'shr(a, -1)');
});

test('a pass is checked on the programs it is given', () => {
  const pick = random(5), mod = Mid.module();
  for (let k = 0; k < 12; k++) {
    const m = randomMid(pick, { loops: k % 2 > 0 }), f = m.fn('f');
    f.name = `f${k}`;
    f.module = mod;
    mod._fns.set(f.name, f as never);
  }
  const right = checkPass(tk.pass('simplify').run(fn => void simplifyFunction(fn as never, {})), mod);
  assert.deepEqual(right.wrong, []);
  assert.ok(right.open.length <= 2, String(right));
  const wrong = checkPass(tk.pass('unsign').each(v => {
    if (/^i32\.(shr|div|rem|lt)_s$/.test(v.kind)) v.replaceWith((b: any) => b[v.kind.replace('_s', '_u')](v.arg(0), v.arg(1)));
  }), mod);
  assert.ok(wrong.wrong.length > 0, String(wrong));
  for (const { example, name } of wrong.wrong) {
    // run both by hand on the input it names
    const inputs = example!.input.split(', ').map(x => Number(x.split(' = ')[1]));
    assert.equal(String(mod.run(name, inputs)), example!.gives[0]);
    assert.notEqual(example!.gives[0], example!.gives[1]);
  }
  assert.equal(checkPass(tk.pass('drop').module(m => void m.remove('f0')), mod).results[0].reason, 'the pass removed it');
});

test('a lowering to a machine IR with meanings, and calls that make no sense', () => {
  const target = tk.ir('machine').use(tk.frag.edges)
    .op('li', means({ attrs: { imm: 'i32' } }, (_, __, { imm }) => imm))
    .op('min', means({ args: 2 }, ({ i32 }, [x, y]) => i32.min_s(x, y)))
    .op('max', means({ args: 2 }, ({ i32 }, [x, y]) => i32.max_s(x, y)))
    .op('minu', means({ args: 2 }, ({ i32 }, [x, y]) => i32.min_u(x, y)));
  const lower = (name: string, min: 'min' | 'minu') => tk.lower(Dsp, target, name)
    .op('const', (v, b) => b.li(v.value))
    .op('clamp', (v, b, [x]) => b.max(b[min](x, b.li(v.hi)), b.li(v.lo)));
  assert.equal(String(checkLowering(lower('right', 'min'))), 'right: 2 right');
  assert.deepEqual(checkLowering(lower('wrong', 'minu')).wrong.map(r => r.name), ['clamp']);

  assert.throws(() => checkRules(Dsp as never), /rules is a rule set, made with tk.rules/);
  assert.throws(() => checkLowering(Mid as never), /lowering is one made with tk.lower/);
  assert.throws(() => checkPass(tk.std.dce, Dsp as never), /mod is a module/);
  assert.throws(() => checkOps(undefined as never), /IR is one made with tk.ir/);
});

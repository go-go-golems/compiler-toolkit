import test from 'node:test';
import assert from 'node:assert/strict';
import { builtins, word } from '../src/builtins.ts';

test('word evaluators preserve precision until the opcode specifies truncation', () => {
  const max = word(-1n), minSigned = 1n << 255n;
  const samples: [string, bigint[], bigint][] = [
    ['add', [max, 1n], 0n], ['sub', [0n, 1n], max], ['mul', [max, max], 1n],
    ['div', [max, 0n], 0n], ['sdiv', [minSigned, max], minSigned],
    ['sdiv', [word(-7n), 2n], word(-3n)], ['smod', [word(-7n), 2n], max],
    ['mod', [1n, 0n], 0n], ['addmod', [max, 1n, 3n], 1n],
    ['mulmod', [max, 2n, 7n], 2n], ['mulmod', [max, max, 0n], 0n],
    ['exp', [max, max], max], ['exp', [0n, 0n], 1n],
    ['slt', [max, 0n], 1n], ['sgt', [0n, max], 1n],
    ['byte', [0n, minSigned], 128n], ['byte', [31n, 257n], 1n],
    ['byte', [max, max], 0n], ['shl', [max, 1n], 0n], ['shr', [256n, max], 0n],
    ['sar', [max, minSigned], max], ['sar', [255n, 1n], 0n],
    ['signextend', [0n, 128n], word(-128n)], ['signextend', [max, 128n], 128n],
  ];
  for (const [name, args, expected] of samples) {
    const op = builtins.get(name)!;
    assert.equal(op.args, args.length, name);
    assert.equal(op.evaluate!(...args), expected, name);
  }
});

import { parse } from '../src/parse.ts';
import { check } from '../src/check.ts';

test('lexical identities, comments, forward functions, strings and switch words', () => {
  const ast = parse(String.raw`{
    // Shorthand block syntax
    { let x := f("A\x42") /* forward */ function f(v) -> r { r := v } }
    { let x := hex"41_42" switch x case true {} case 2 {} }
  }`);
  const { code } = check(ast);
  assert.equal(new Set(code.variables.values()).size, 4);
  assert.deepEqual([...code.words.values()], [0x4142n << 240n, 0x4142n << 240n, 1n, 2n]);
  assert.equal(code.calls.size, 1);
});

test('syntax errors are localized and numeric conversion is bounded', () => {
  for (const [body, message] of [
    ['/*', /unterminated comment/], ['let a := "bad', /unterminated string/],
    ['pop(hex"0")', /hex digit/], ['pop(0xzz)', /word literal/],
    ['pop(' + '9'.repeat(2000) + ')', /256 bits/], ['pop(' + (1n << 256n) + ')', /256 bits/],
    ['pop("' + 'a'.repeat(33) + '")', /32 bytes/],
    ['pop(1.0)', /word literal/], ['switch 0', /needs a case/], ['let x := add(0,)', /identifier/],
    ['pop(' + 'not('.repeat(256) + '1' + ')'.repeat(257), /nesting/],
  ] as const) {
    assert.throws(() => check(parse('{\n' + body + '\n}')), message, body);
  }
  assert.throws(() => parse('{\n  % }'), /2:3/);
  assert.throws(() => parse('{} trailing'), /after object/);
});

test('reject shadowing, invalid references, arities and misplaced control even in unreachable code', () => {
  for (const [body, message] of [
    ['let x := x', /unknown variable x/], ['let x { let x }', /shadowing/],
    ['let x function f() { pop(x) }', /cannot capture/],
    ['let add', /reserved builtin/], ['function f(x) -> x {}', /duplicate/],
    ['let a, a', /repeated target/], ['let a a, a := f() function f() -> x, y {}', /repeated target/],
    ['function f() -> a, b {} let x := f()', /yields 2/],
    ['let a := mstore(1, 2)', /yields 0/], ['add(0, 1)', /expected 0/],
    ['pop(add(1))', /expects 2/], ['f() function f(x) {}', /expects 1/],
    ['stop() foo()', /unsupported.*foo/], ['pop(datasize("no"))', /unknown object/],
    ['pop(memoryguard(true))', /numeric literal/], ['pop(memoryguard(add(1,2)))', /one literal/],
    ['switch 1 case true {} case 0x01 {}', /duplicate switch/],
    ['for { let x } true {} {} pop(x)', /unknown variable/],
    ['for { function f() {} } 1 {} {}', /initialization/],
    ['for {} 1 { break } {}', /outside a loop/],
    ['for {} 1 {} { function f() { continue } }', /outside a loop/],
    ['leave', /outside a function/],
  ] as const) assert.throws(() => check(parse('{ ' + body + ' }')), message, body);
  assert.throws(() => check(parse('object "X" { code {} data "a" "" object "a" { code {} } }')), /duplicate object/);
});

import { tk } from '@go-go-golems/compiler-toolkit';
import { lower } from '../src/ir.ts';

test('sealed loop and switch edges preserve variables through continue, break and leave', () => {
  const m = lower(check(parse(`{
    function sum(n) -> total {
      for { let i } lt(i, n) { i := add(i, 1) } {
        switch i case 2 { continue } case 5 { break }
        total := add(total, i)
      }
      if eq(total, 8) { leave }
      total := add(total, 11)
    }
  }`)).code);
  const key = m.fns[1].name;
  for (const mod of [m, m.clone().apply(tk.std.fold).apply(tk.std.dce).apply(tk.std.verifySSA)]) {
    assert.equal(mod.run(key, [10n]), 8n);
    assert.equal(mod.run(key, [4n]), 15n);
    assert.equal(mod.run(key, [0n]), 11n);
  }
});

import { evm } from '../src/index.ts';

test('inspect first, compile both variants and preserve the original SSA', () => {
  const g = evm.compiler('{ mstore(0, add(40, 2)) return(0, 32) }');
  assert.ok(g.stages().filter(s => !!s.label).describe().length);
  assert.equal(g.runs('source'), 0);
  const trial = evm.standard.derive('no folding').use(p => p.steps().get('fold').disable());
  const raw = g.get('ir').code;
  for (const p of [evm.standard, evm.baseline, trial, evm.standard]) {
    g.set('plan', p);
    assert.ok(g.get('bytecode') instanceof Uint8Array);
    assert.equal(g.runs('listing'), g.runs('stack') - 1);
    assert.equal(g.get('listing').includes('ADD '), p !== evm.standard);
    assert.equal(g.get('ir').code, raw);
    assert.equal(raw.fn('main').values().filter(v => String(v.kind) === 'evm.add').length, 1);
  }
});

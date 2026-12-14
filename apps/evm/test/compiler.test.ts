import test from 'node:test';
import assert from 'node:assert/strict';
import { builtins, word } from '../src/builtins.ts';
import { parse } from '../src/parse.ts';
import { check } from '../src/check.ts';
import { tk } from '@go-go-golems/compiler-toolkit';
import { lower } from '../src/ir.ts';
import { evm } from '../src/index.ts';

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
    assert.equal(raw.fn('main').values('evm.add').length, 1);
  }
});

test('nesting reaches the parser limit across calls, blocks and objects', () => {
  const chain = (n: number) => '{ pop(' + 'not('.repeat(n) + '1' + ')'.repeat(n) + ') }';
  const blocks = (n: number) => '{'.repeat(n) + 'stop()' + '}'.repeat(n);
  const objects = (n: number) => Array.from({ length: n }, (_, i) => 'object "O' + i + '" {code {}').join('') + '}'.repeat(n);
  for (const src of [chain(254), blocks(256), objects(256)]) assert.ok(evm.compiler(src).get('bytecode').length);
  for (const src of [chain(255), blocks(257), objects(257)]) assert.throws(() => parse(src), /nesting/);
});

test('typed op declarations and contextual help can be inspected without compiling', () => {
  const g = evm.compiler('broken source');
  assert.ok(g.stages().get('plan').help().summary);
  assert.equal(evm.ir.ops().get('evm.add').args, 2);
  assert.match(evm.ir.ops().get('evm.add').help().summary!, /Pure/);
  assert.ok(evm.ir.complete('evm.s').some(o => o.name === 'evm.sstore'));
  assert.throws(() => evm.standard.steps().get('fold').disable());
  assert.equal(g.runs('syntax'), 0);
  if (false) {
    // @ts-expect-error A preset name is not a pipeline.
    g.set('plan', 'standard');
    // @ts-expect-error A native ADD needs two operands.
    evm.ir.builder()['evm.add']();
    // @ts-expect-error The graph exposes bytecode as bytes.
    const hex: string = g.get('bytecode');
  }
});

test('pipeline guards execute on demand and only unused pure operations disappear', () => {
  let guards = 0;
  const plan = evm.standard.derive('guarded').step('again', tk.std.fold);
  plan.steps().get('again').when(() => { guards++; return true; });
  const g = evm.compiler('{ let a := mul(6, 7) let b := mload(0) let c := sload(1) sstore(0, msize()) }', plan);
  plan.steps().describe();
  g.get('ir');
  assert.equal(guards, 0);
  const f = g.get('optimized').code.fn('main');
  assert.equal(guards, 1);
  assert.equal(f.values('evm.mul').length, 0);
  assert.deepEqual(f.values().filter(v => v.kind.startsWith('evm.')).map(v => v.kind),
    ['evm.mload', 'evm.sload', 'evm.msize', 'evm.sstore']);
  g.get('bytecode');
  assert.equal(guards, 1);
  plan.steps().get('dce').disable();
  g.set('plan', plan);
  assert.ok(g.get('optimized').code.fn('main').values('const').some(v => v.attrs.value === 42n));
  assert.equal(g.runs('ir'), 1);
  assert.equal(guards, 2);
});

test('mandatory word validation rejects invalid constants injected by a custom pass', () => {
  const bad = tk.pass('out-of-range').each(v => {
    if (v.is('const')) v.setAttr('value', 1n << 256n);
  });
  const g = evm.compiler('{ pop(0) }', evm.baseline.derive('invalid').use(bad));
  assert.throws(() => g.get('bytecode'), /unsigned 256-bit word/);
});

test('symbolic size bound is independent of the smaller deployment limits', () => {
  const source = (n: number) => 'object "X" { code { stop() } data "d" "' + 'a'.repeat(n) + '" }';
  const full = evm.compiler(source(0xfffe)).get('layout');
  assert.equal(full.bytes.length, 0xffff);
  assert.equal(full.symbols.get('X')!.size, 0xffff);
  assert.throws(() => evm.compiler(source(0xffff)).get('bytecode'), /exceeds 65535/);
  assert.throws(() => parse(source(0x10000)), /image limit/);
  for (const name of ['.metadata', 'x.y']) {
    const src = 'object "R" { code { pop(dataoffset("' + name + '")) } data "' + name + '" "" }';
    assert.throws(() => evm.compiler(src).get('checked'), /unknown object or data/);
  }
});

test('stack diagnostics identify the precise DUP and SWAP depth', () => {
  function program(depth: number, repeat: boolean) {
    const names = Array.from({ length: depth }, (_, i) => 'v' + i);
    const vars = names.map(x => 'let ' + x + ' := calldataload(0)').join(' ');
    const uses = names.slice(repeat ? 0 : 1).reverse().map(x => 'pop(' + x + ')').join(' ');
    return '{ ' + vars + '\npop(v0) ' + uses + ' }';
  }
  for (const plan of [evm.baseline, evm.standard]) {
    assert.ok(evm.compiler(program(16, true), plan).get('bytecode').length);
    assert.throws(() => evm.compiler(program(17, true), plan).get('bytecode'), /2:1.*DUP17/);
    assert.throws(() => evm.compiler(program(18, false), plan).get('bytecode'), /2:1.*SWAP17/);
  }
  const names = Array.from({ length: 1025 }, (_, i) => 'a' + i).join(',');
  assert.throws(() => parse('{ let ' + names + ' }'), /more items/);
  assert.throws(() => parse('{ ' + names + ' := f() }'), /more items/);
  assert.throws(() => parse('{ f(' + names + ') }'), /more items/);
});

test('validate dotted identifiers and reserve machine-only instructions in all declaration positions', () => {
  for (const bad of ['x..y', 'x.', 'dup1', 'swap16', 'push0', 'push32', 'jump', 'jumpi', 'jumpdest', 'pc']) {
    for (const body of ['function NAME() {}', 'function f(NAME) {}', 'function f() -> NAME {}', 'let NAME'])
      assert.throws(() => check(parse('{ ' + body.replace('NAME', bad) + ' }')), /identifier|reserved/, bad);
  }
  evm.compiler('{ let x.y := 1 pop(x.y) }').get('checked');
});

test('balance Unicode direction marks within each comment', () => {
  for (const src of ['{ // \u202c\n}', '{ /* \u202d */ }', '{ // \u202e\n// \u202c\n}'])
    assert.throws(() => parse(src), /Unicode direction/);
  parse('{ /* \u202e text \u202c */ }');
});

test('function declarations in a nested loop use the innermost loop context', () => {
  const post = '{ for { for {} 0 { function f() {} } {} } 0 {} {} }';
  assert.ok(evm.compiler(post).get('bytecode').length);
  assert.throws(() => check(parse('{ for { for { function f() {} } 0 {} {} } 0 {} {} }')), /initialization/);
});

test('stack height includes live caller frames and the jump target', () => {
  const chain = (n: number) => '{ f0() ' + Array.from({ length: n }, (_, i) =>
    'function f' + i + '() { ' + (i + 1 < n ? 'f' + (i + 1) + '()' : '') + ' }').join(' ') + ' }';
  assert.ok(evm.compiler(chain(1023)).get('bytecode').length);
  assert.throws(() => evm.compiler(chain(1024)).get('bytecode'), /call stack exceeds 1024/);
});

test('edited calls cannot silently change the result count', () => {
  const bad = tk.pass('bad-call').each(v => {
    if (v.is('invoke')) v.setAttr('count', 1);
  });
  const g = evm.compiler('{ f() function f() {} }', evm.baseline.derive('invalid').use(bad));
  assert.throws(() => g.get('stack'), /call signature mismatch/);
});

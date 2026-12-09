// CTK-JS-001: what the listing does not give exactly, recovered from the program's source (src/source.ts), and refused
// whenever the source does not settle it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { HostRuntime, InternalError, heapNumberText, importProgram, literalSites, parseSource, printG6, printsAs, translate } from '../src/index.ts';
import { fixture } from './corpus.ts';

test('numbers print as V8 prints them: %g with six digits, round half to even on the exact value', () => {
  // the left column as C's printf("%g") prints it (glibc), checked by hand against V8's listings where they occur
  const cases: [number, string][] = [
    [1 / 3, '0.333333'], [3.141592653589793, '3.14159'], [1.7976931348623157e308, '1.79769e+308'], [5e-324, '4.94066e-324'],
    [365.25, '365.25'], [0.5, '0.5'], [-0.25, '-0.25'], [1e21, '1e+21'], [123456.5, '123456'], [123457.5, '123458'],
    [3.140625, '3.14062'], [1.234375, '1.23438'], [0.0001, '0.0001'], [0.00001, '1e-05'], [999999.5, '1e+06'], [NaN, 'nan'], [-Infinity, '-inf'],
  ];
  for (const [x, want] of cases) assert.equal(printG6(x), want, String(x));
  assert.equal(heapNumberText(2147483648), '2147483648.0');
  assert.equal(heapNumberText(-0), '-0.0');
  assert.equal(heapNumberText(2 ** 60), '1.15292e+18');
});

test('strings: two-byte characters in either form glibc gives them, long strings by their length', () => {
  assert.ok(printsAs('café', '<String[4]: #caf\\xe9>'));
  assert.ok(printsAs('a✓b', '<String[3]: u#a\\x2713b>'));
  assert.ok(printsAs('日本', '<String[2]: u#å,>'));
  assert.ok(!printsAs('日本', '<String[2]: u#xx>'));
  assert.ok(printsAs('x'.repeat(1100), '<String[1100]: #...<truncated>>>'));
  assert.ok(!printsAs('x'.repeat(1100), '<String[1100]: u#...<truncated>>>'));
});

test('the literals of a function in the order V8 emits them: dead code left out, a for loop\'s update after its body', () => {
  const src = 'function f(n) { 0 && g([1]); for (let i = 0; i < n; i = i + [2][0]) h([3, n]); if (false) [4]; return [{ a: n }, [5]]; [6]; }';
  const sites = literalSites(parseSource(src).root.children[0]);
  assert.deepEqual(sites.map(s => src.slice(s.node.start, s.node.end)), ['[3, n]', '[2]', '[{ a: n }, [5]]', '{ a: n }']);
  assert.deepEqual(sites.map(s => [s.shape.count, s.shape.elementsKind ?? 'object', s.shape.shallow]), [[2, 'PACKED_SMI_ELEMENTS', true], [1, 'PACKED_SMI_ELEMENTS', true], [2, 'PACKED_ELEMENTS', false], [1, 'object', true]]);
});

test('destructuring defaults in the order V8 emits them: a nested pattern\'s default first, a member target before its default', () => {
  // the order node 22.23.5's bytecode creates these literals in (captured from these functions; review of PR #39)
  const cases: [string, string[]][] = [
    ['function nested({ a: { b = { v: 1 } } = { v: 2, w: 3 } }) { return b; }', ['{ v: 2, w: 3 }', '{ v: 1 }']],
    ['function member(arr, o) { [o[[7, 8, 9][0]] = [1, 2]] = arr; return o; }', ['[7, 8, 9]', '[1, 2]']],
    ['function arrayNested([[x = { p: 1 }] = [{ q: 1, r: 2, s: 3 }]]) { return x; }', ['[{ q: 1, r: 2, s: 3 }]', '{ p: 1 }']],
  ];
  for (const [src, order] of cases) {
    const sites = literalSites(parseSource(src).root.children[0]);
    assert.deepEqual(sites.map(s => src.slice(s.node.start, s.node.end)), order, src);
  }
});

test('a number two literals of the function print alike is refused, not guessed', () => {
  const c = fixture('boilerplates.js');
  // the same function with a second literal V8 prints as 0.333333
  const source = c.source.replace('const third = 0.3333333333333333;', 'const third = 0.3333333333333333 + 0 * 0.33333333333333337;');
  assert.equal(source.length, c.source.length + ' + 0 * 0.33333333333333337'.length);
  const numbers = [...importProgram(c.listing, source).functions.values()].find(f => f.id === 'numbers')!;
  const k = numbers.constants.find(x => x.kind === 'inexact' && /HeapNumber 0\.333333/.test(x.text));
  assert.ok(k && k.kind === 'inexact' && /the source has 2 numbers V8 prints so: 0\.3333333333333333, 0\.33333333333333337/.test(k.what), JSON.stringify(k));
});

test('literals that do not line up with the bytecode\'s are refused, with the reason', () => {
  const c = fixture('boilerplates.js');
  // one array literal fewer in `dead` (its switch's first case): the counts differ
  const source = c.source.replace("case 1: out.push([flag, 'one']); break;", "case 1: out.push(flag + 'one'); break;    ");
  const dead = [...importProgram(c.listing, source).functions.values()].find(f => f.id === 'dead')!;
  const why = dead.constants.filter(x => x.kind === 'inexact').map(x => (x as { what: string }).what);
  assert.ok(why.length && why.every(w => /the source has 4 literals V8 makes with a boilerplate, the bytecode 5/.test(w)), why.join('\n'));
  // without the source, nothing is recovered
  const plain = [...importProgram(c.listing).functions.values()].find(f => f.id === 'dead')!;
  assert.ok(plain.constants.some(x => x.kind === 'inexact'));
});

test('a computed slot of a literal read before the bytecode stored it is an internal error, not undefined', () => {
  const c = fixture('boilerplates.js');
  const { module } = translate(importProgram(c.listing, c.source));
  // drop the stores of `shapes`' first literal: its computed properties are read by JSON.stringify
  const f = module.fn('shapes');
  const store = (f.values() as { kind: string; attrs: Record<string, unknown>; erase(): void }[]).find(v => v.kind === 'define_own' && v.attrs.key === 'c')!;
  store.erase();
  module.apply(tk.std.verifySSA);
  const rt = new HostRuntime(module, Object.create(globalThis, { console: { value: { log() {} } } }));
  assert.throws(() => rt.runMain(() => {}), (e: unknown) => e instanceof InternalError && /shapes@9, property c: read before the bytecode stored it/.test((e as Error).message));
});

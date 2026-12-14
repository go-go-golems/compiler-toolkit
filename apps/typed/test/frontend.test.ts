// The front end, the lifter and the evaluator: positioned errors, the meaning of small programs, and the corpus at r0
// against the workbench's evaluator (test/fixtures/reference-r0.json; Candela runs in `npm run test:corpus`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CompileError, compile, compileSource, projectFrom } from '../src/project.ts';
import { readProject } from '../src/read-project.ts';
import { Memory, casesFrom, evaluate } from '../src/eval.ts';
import { fnDigest } from '../src/reference.ts';
import { toBits, fromBits } from '../src/f32.ts';

const corpus = fileURLToPath(new URL('../corpus/', import.meta.url));
const reference = JSON.parse(readFileSync(new URL('./fixtures/reference-r0.json', import.meta.url), 'utf8'));

const run = (source: string, fn: string, args: number[], mem = new Uint8Array(1024)) =>
  evaluate(compileSource(source), fn, args, mem);

test('a type error names its line and column', () => {
  assert.throws(() => compileSource('function f(x: i32): i32 {\n  return x + true;\n}\n'), (e: unknown) => {
    assert.ok(e instanceof CompileError);
    assert.equal(e.file, 'main.typed');
    assert.equal(e.line, 2);
    assert.match(e.message, /^main\.typed:2:\d+: expected i32, got bool/);
    return true;
  });
});

test('an error in the second file of a project names that file and its own line', () => {
  const p = projectFrom('two', {
    'project.json': JSON.stringify({ sources: ['a.typed', 'b.typed'] }),
    'a.typed': 'function one(): i32 {\n  return 1;\n}\n',
    'b.typed': 'function two(): i32 {\n  let y: i32 = 2;\n  return y + undefinedName;\n}\n',
  });
  assert.throws(() => compile(p), (e: unknown) => {
    assert.ok(e instanceof CompileError);
    assert.equal(e.file, 'b.typed');
    assert.equal(e.line, 3);
    return true;
  });
});

test('i32 arithmetic, division traps and shifts as the target computes them', () => {
  const src = `
function f(a: i32, b: i32): i32 { return a / b + (a % b) * 100; }
function g(a: i32, s: i32): i32 { return (a << s) ^ (a >> s) ^ (a >>> s); }`;
  assert.equal(run(src, 'f', [17, 5]).result, 3 + 200);
  assert.equal(run(src, 'f', [-17, 5]).result, -3 - 200);
  assert.equal(run(src, 'f', [1, 0]).trap, 'division by zero');
  assert.equal(run(src, 'f', [-2147483648, -1]).trap, 'division overflow');
  const a = -1234567,
    s = 37;
  assert.equal(run(src, 'g', [a, s]).result, (a << s) ^ (a >> s) ^ (a >>> s));
});

test('f32 values are their bits; min and max are IEEE minimumNumber and maximumNumber', () => {
  const src = `
function h(x: f32, y: f32): f32 { return Math.min(x, y) + Math.sqrt(y); }`;
  const r = run(src, 'h', [toBits(2.5), toBits(16)]);
  assert.equal(fromBits(r.result as number), 6.5);
  const nan = run(src, 'h', [0x7fc00000, toBits(4)]);
  assert.equal(fromBits(nan.result as number), 6); // min(NaN, 4) is 4
});

test('a buffer argument lives in guest memory; a checked index out of range traps', () => {
  const src = `
function at(s: string, i: i32): i32 { return s.charCodeAt(i); }`;
  const mem = new Memory();
  const s = mem.string('hey', 's');
  assert.equal(evaluate(compileSource(src), 'at', [s, 1], mem.image()).result, 'e'.charCodeAt(0));
  assert.equal(evaluate(compileSource(src), 'at', [s, 3], mem.image()).trap, 'checked address out of range');
});

test('the step limit stops a loop that does not end', () => {
  const r = run('function spin(n: i32): i32 { let i: i32 = 0; while (n === n) { i = i + 1; } return i; }', 'spin', [1]);
  assert.equal(r.limit, true);
  assert.ok(r.trap);
});

test('cases are deterministic and follow the project inputs', () => {
  const mod = compileSource('function f(a: i32, b: i32): i32 { return a + b; }', { f: { a: [5, 5] } });
  const cs = casesFrom(mod, 'f', { count: 10 });
  assert.equal(cs.length, 10);
  assert.ok(cs.every(c => c.args[0] === 5));
  assert.deepEqual(
    cs.map(c => c.args[1]),
    casesFrom(mod, 'f', { count: 10 }).map(c => c.args[1]),
  );
});

const projects = readdirSync(corpus)
  .filter(id => id !== 'candela')
  .sort();
test(`every corpus project (${projects.length}) means at r0 what the workbench's evaluator says`, () => {
  let fns = 0;
  for (const id of projects) {
    const mod = compile(readProject(corpus + id));
    for (const f of mod.fns) {
      assert.deepEqual(fnDigest(mod, f.name), reference[id][f.name], `${id}.${f.name}`);
      fns++;
    }
    assert.equal(mod.fns.length, Object.keys(reference[id]).length, id);
  }
  assert.ok(fns > 100);
});

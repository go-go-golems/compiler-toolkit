// The backend at r0: the image of each corpus project agrees with the evaluator, and the parts of the convention
// that small programs do not reach (spills, many arguments, f32 past fa7, record results, values across calls).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile, compileSource } from '../src/project.ts';
import { readProject } from '../src/read-project.ts';
import { lower, listing, runImage } from '../src/backend/index.ts';
import { imageAgrees } from '../src/check.ts';
import { Memory } from '../src/eval.ts';
import { toBits, fromBits } from '../src/f32.ts';

const corpus = fileURLToPath(new URL('../corpus/', import.meta.url));

const agreesAll = (source: string) => {
  const mod = compileSource(source);
  const { image } = lower(mod);
  const r = imageAgrees(mod, image);
  assert.deepEqual(r.failures, []);
  assert.ok(r.agree > 0);
  return { mod, image };
};

test('eleven arguments: eight in a0-a7, three in stack words; nine f32 arguments: the ninth in an x register', () => {
  const { image } = agreesAll(`
function many(a: i32, b: i32, c: i32, d: i32, e: i32, f: i32, g: i32, h: i32, i: i32, j: i32, k: i32): i32 {
  return a - b + c * d - e + f - g + h * i - j + k;
}
function callMany(x: i32): i32 { return many(x, 2, 3, 4, 5, 6, 7, 8, 9, x, 11) + many(1, x, 3, 4, 5, 6, 7, 8, 9, 10, x); }
function floats(a: f32, b: f32, c: f32, d: f32, e: f32, f: f32, g: f32, h: f32, i: f32): f32 {
  return a + b * c - d + e * f - g + h * i;
}
function callFloats(x: f32): f32 { return floats(x, 1.5, 2.0, x, 3.0, 4.0, 5.0, 6.0, x); }`);
  const r = runImage(image, 'callFloats', [toBits(2)], new Uint8Array(1024));
  assert.equal(fromBits(r.result as number), 2 + 1.5 * 2 - 2 + 3 * 4 - 5 + 6 * 2);
});

test('values live across calls go to callee-saved registers; many live values spill', () => {
  const sums = Array.from({ length: 40 }, (_, i) => `let v${i}: i32 = x * ${i + 3} + sq(x + ${i});`).join('\n  ');
  const total = Array.from({ length: 40 }, (_, i) => `v${i}`).join(' + ');
  const { image } = agreesAll(`
function sq(x: i32): i32 { return x * x; }
function pressure(x: i32): i32 {
  ${sums}
  return ${total};
}`);
  assert.match(listing(image), /sw s\d+, \d+\(sp\)/);
});

test('a record result comes back in registers, and a value record argument is its leaves', () => {
  agreesAll(`
value record V { a: i32; b: f32; c: i32; }
function make(n: i32, f: f32): V { return V(n + 1, f * 2.0, n * n); }
function use(n: i32, f: f32): f32 { const v: V = make(n, f); return v.b + f32(v.a + v.c) + side(v.a); }
function side(n: i32): f32 { const w: V = make(n, 0.5); return w.b - f32(w.c); }`);
});

test('a division traps where the evaluator traps; a checked index out of range is an ebreak', () => {
  const { mod, image } = agreesAll(`
function q(a: i32, b: i32): i32 { return a / b + a % b; }
function at(s: string, i: i32): i32 { return s.charCodeAt(i); }`);
  assert.equal(runImage(image, 'q', [1, 0], new Uint8Array(1024)).trap, 'ebreak');
  assert.equal(runImage(image, 'q', [-2147483648, -1], new Uint8Array(1024)).trap, 'ebreak');
  const mem = new Memory();
  const s = mem.string('ab', 's');
  assert.equal(runImage(image, 'at', [s, 1], mem.image()).result, 98);
  assert.equal(runImage(image, 'at', [s, 2], mem.image()).trap, 'ebreak');
  assert.ok(mod);
});

const projects = readdirSync(corpus)
  .filter(id => id !== 'candela')
  .sort();
test(`r0: the image of every corpus project (${projects.length}) agrees with the evaluator`, () => {
  let cases = 0;
  for (const id of projects) {
    const mod = compile(readProject(corpus + id));
    const r = imageAgrees(mod, lower(mod).image);
    assert.deepEqual(r.failures, [], id);
    cases += r.agree;
  }
  assert.ok(cases > 5000);
});

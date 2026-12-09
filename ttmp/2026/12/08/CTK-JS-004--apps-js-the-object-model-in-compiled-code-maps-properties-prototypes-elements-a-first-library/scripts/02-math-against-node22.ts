// 02-math-against-node22.ts — runtime/math.rtq against node 22.23.5's Math, bit for bit (any NaN equals any NaN):
//   1. the explicit cases of apps/js/test/math-probes.ts (a grid of special values and fdlibm's thresholds for every
//      one-argument function, every pair of 24 values for the two-argument ones, int32 boundaries for clz32 and imul,
//      max/min/hypot with no argument and one), called the way compiled code calls them (ProbeMathCall);
//   2. `count` generated doubles per function of HASHED (10^5 by default; design-doc/01 §7.2), run inside the engine by
//      ProbeMathHash and compared through their hash; on a difference, the first differing inputs are named;
//   3. Math.random's first 256 values, against node 22.23.5 --random-seed=42.
// node 22.23.5 computes every case twice, through the builtin (Reflect.apply) and through a function TurboFan has
// optimized (warmed up first), and the two must agree. The port runs on WebAssembly. With --fixture, writes
// apps/js/test/math-node22.ts: the explicit results, the hashes over the first 1000 and 10^5 generated inputs, and the
// random values, for the test suite (whose host node may be another version).
//
// Usage: node --conditions=ctk-source scripts/02-math-against-node22.ts [count] [--fixture]
// (node 22.23.5 at ~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node, or $NODE22)
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { onWasm } from '../../../../../../apps/js/test/image-harness.ts';
import { HASHED, HASH_BASIS, HASH_COUNTS, MATH_FUNCTIONS, explicitCases, generated, hashSeed, hashStep, mathModule } from '../../../../../../apps/js/test/math-probes.ts';

const args = process.argv.slice(2);
const count = Number(args.find(a => /^\d+$/.test(a)) ?? 100000);
const fixture = args.includes('--fixture');
if (fixture && count < Math.max(...HASH_COUNTS)) throw new Error(`--fixture needs count ≥ ${Math.max(...HASH_COUNTS)}`);
const NODE22 = process.env['NODE22'] ?? `${homedir()}/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node`;
const RANDOMS = 256;
const same = (a: number, b: number) => (Number.isNaN(a) ? Number.isNaN(b) : Object.is(a, b));

// ---------------------------------------------------------------- the inputs
const cases = explicitCases();
const gens = HASHED.map(([name, , arity, gx, gy], i) => {
  const xs = new Float64Array(count);
  const ys = new Float64Array(count);
  for (let k = 0; k < count; k++) {
    xs[k] = generated(hashSeed(i), k, gx);
    if (arity === 2) ys[k] = generated(hashSeed(i) + 1000003, k, gy!);
  }
  return { name, arity, xs, ys };
});

// ---------------------------------------------------------------- node 22.23.5
const dir = mkdtempSync(join(tmpdir(), 'ctk-math-'));
const f64 = (a: Float64Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const caseArgs = new Float64Array(cases.length * 2);
cases.forEach(([, a], i) => ((caseArgs[2 * i] = a[0] ?? 0), (caseArgs[2 * i + 1] = a[1] ?? 0)));
writeFileSync(join(dir, 'cases.json'), JSON.stringify({ cases: cases.map(([n, a]) => [n, a.length]), gens: gens.map(g => [g.name, g.arity]), count, randoms: RANDOMS }));
writeFileSync(join(dir, 'cases.f64'), f64(caseArgs));
gens.forEach((g, i) => (writeFileSync(join(dir, `x${i}.f64`), f64(g.xs)), writeFileSync(join(dir, `y${i}.f64`), f64(g.ys))));
const program = `
const fs = require('fs'), path = require('path');
const dir = process.argv[1];
// Math.random first: its cache is filled on the first call
const randoms = new Float64Array(${RANDOMS});
for (let i = 0; i < randoms.length; i++) randoms[i] = Math.random();
fs.writeFileSync(path.join(dir, 'random.out'), new Uint8Array(randoms.buffer));
const read = f => { const b = fs.readFileSync(path.join(dir, f)); return new Float64Array(b.buffer, b.byteOffset, b.byteLength / 8); };
const spec = JSON.parse(fs.readFileSync(path.join(dir, 'cases.json'), 'utf8'));
const disagree = [];
const hot = new Map();
const hotOf = (name, argc) => {
  const key = name + '/' + argc;
  let f = hot.get(key);
  if (!f) {
    const params = ['a', 'b'].slice(0, argc);
    f = new Function(...params, 'return Math.' + name + '(' + params.join(', ') + ');');
    for (let i = 0; i < 100000; i++) f(1.5 + (i & 7), (i & 15) - 7.5);
    hot.set(key, f);
  }
  return f;
};
const same = (a, b) => (Number.isNaN(a) ? Number.isNaN(b) : Object.is(a, b));
// the explicit cases
const ca = read('cases.f64');
const out = new Float64Array(spec.cases.length);
spec.cases.forEach(([name, argc], i) => {
  const a = [ca[2 * i], ca[2 * i + 1]].slice(0, argc);
  const c = Reflect.apply(Math[name], Math, a), h = hotOf(name, argc)(...a);
  if (!same(c, h)) disagree.push(name + '(' + a.join(', ') + '): ' + c + ' ' + h);
  out[i] = c;
});
fs.writeFileSync(path.join(dir, 'cases.out'), new Uint8Array(out.buffer));
// the generated inputs
spec.gens.forEach(([name, arity], i) => {
  const xs = read('x' + i + '.f64'), ys = read('y' + i + '.f64');
  const f = Math[name], g = hotOf(name, arity);
  const r = new Float64Array(xs.length);
  for (let k = 0; k < xs.length; k++) {
    const c = arity === 1 ? f(xs[k]) : f(xs[k], ys[k]);
    const h = arity === 1 ? g(xs[k]) : g(xs[k], ys[k]);
    if (!same(c, h) && disagree.length < 50) disagree.push(name + '(' + xs[k] + (arity === 2 ? ', ' + ys[k] : '') + '): ' + c + ' ' + h);
    r[k] = c;
  }
  fs.writeFileSync(path.join(dir, 'g' + i + '.out'), new Uint8Array(r.buffer));
});
process.stdout.write(JSON.stringify({ version: process.version, disagree }));
`;
const res = spawnSync(NODE22, ['--random-seed=42', '-e', program, dir], { encoding: 'utf8', maxBuffer: 1 << 26 });
if (res.status !== 0) throw new Error(`node 22: ${res.stderr}`);
const { version, disagree } = JSON.parse(res.stdout) as { version: string; disagree: string[] };
const readOut = (f: string) => {
  const b = readFileSync(join(dir, f));
  return new Float64Array(b.buffer, b.byteOffset, b.byteLength / 8);
};
const caseWant = readOut('cases.out');
const randomWant = readOut('random.out');
const genWant = gens.map((_, i) => readOut(`g${i}.out`));
rmSync(dir, { recursive: true });
console.log(`node ${version}: ${cases.length} explicit cases, ${gens.length} × ${count} generated inputs; the builtin and optimized code disagree on ${disagree.length}`);
for (const d of disagree.slice(0, 10)) console.log(`  ${d}`);

// ---------------------------------------------------------------- the port on WebAssembly
const run = onWasm(mathModule());
const index = new Map(MATH_FUNCTIONS.map(([n], i) => [n, i]));
const call = (name: string, a: number[]) => run.call('ProbeMathCall', [index.get(name)!, a.length, a[0] ?? 0, a[1] ?? 0]) as number;
let bad = 0;
cases.forEach(([name, a], i) => {
  const got = call(name, a);
  if (!same(got, caseWant[i]) && bad++ < 30) console.log(`DIFF ${name}(${a.join(', ')}): port ${got}, node 22 ${caseWant[i]}`);
});
console.log(`explicit: ${bad} of ${cases.length} differ`);

const hashes: Record<string, Record<number, string>> = {};
let badHash = 0;
gens.forEach((g, i) => {
  const counts = [...HASH_COUNTS.filter(c => c < count), count];
  let h = HASH_BASIS;
  const want: Record<number, bigint> = {};
  for (let k = 0; k < count; k++) {
    h = hashStep(h, genWant[i][k]);
    if (counts.includes(k + 1)) want[k + 1] = h;
  }
  hashes[g.name] = Object.fromEntries(HASH_COUNTS.map(c => [c, (want[c] ?? 0n).toString(16).padStart(16, '0')]));
  const [, , , gx, gy] = HASHED[i];
  const got = BigInt.asUintN(64, run.call('ProbeMathHash', [i, count, hashSeed(i), ...gx, ...(gy ?? [0, 0, 0])]) as bigint);
  if (got === want[count]) return;
  badHash++;
  // name the first differing inputs (the JavaScript function on each, through ProbeMathCall: it allocates, so a
  // fresh module for every few thousand inputs)
  let shown = 0;
  let r = onWasm(mathModule());
  for (let k = 0; k < count && shown < 10; k++) {
    if (k % 20000 === 0) r = onWasm(mathModule());
    const a = g.arity === 1 ? [g.xs[k]] : [g.xs[k], g.ys[k]];
    const v = r.call('ProbeMathCall', [index.get(g.name)!, a.length, a[0], a[1] ?? 0]) as number;
    if (!same(v, genWant[i][k])) (shown++, console.log(`DIFF ${g.name}(${a.join(', ')}) [input ${k}]: port ${v}, node 22 ${genWant[i][k]}`));
  }
});
console.log(`generated: ${badHash} of ${gens.length} functions differ on ${count} inputs each`);

let badRandom = 0;
for (let i = 0; i < RANDOMS; i++) {
  const got = call('random', []);
  if (!Object.is(got, randomWant[i]) && badRandom++ < 5) console.log(`DIFF Math.random() #${i}: port ${got}, node 22 --random-seed=42 ${randomWant[i]}`);
}
console.log(`random: ${badRandom} of ${RANDOMS} differ from node 22 --random-seed=42`);

if (fixture) {
  const b64 = (a: Float64Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
  const byName = new Map<string, number[]>();
  cases.forEach(([name], i) => (byName.get(name) ?? byName.set(name, []).get(name)!).push(caseWant[i]));
  const explicit = [...byName].map(([n, v]) => `    ${n}: '${b64(new Float64Array(v))}',`);
  const hashRows = Object.entries(hashes).map(([n, h]) => `    ${n}: { ${HASH_COUNTS.map(c => `${c}: '${h[c]}'`).join(', ')} },`);
  const path = new URL('../../../../../../apps/js/test/math-node22.ts', import.meta.url);
  writeFileSync(
    path,
    `// math-node22.ts — Math on node ${version} (V8 12.4's ieee754.cc, math.tq and math-random.cc), recorded by CTK-JS-004's
// scripts/02-math-against-node22.ts --fixture. The tests' host node may be newer (V8 13 moved several functions to
// other algorithms), so math.test.ts checks runtime/math.rtq against these values. Generated: do not edit.
//   explicit  each function's results on math-probes.ts's explicitCases(), in their order, as base64 of the doubles
//   hashes    the hash of the results on the first 1000 and 100000 generated inputs of each function of HASHED
//   random    the first ${RANDOMS} values of Math.random() under node --random-seed=42, as base64 of the doubles

export const MATH_NODE22 = {
  version: '${version}',
  explicit: {
${explicit.join('\n')}
  } as Record<string, string>,
  hashes: {
${hashRows.join('\n')}
  } as Record<string, Record<number, string>>,
  random: '${b64(randomWant)}',
};
`,
  );
  console.log(`wrote ${path.pathname}`);
}
process.exit(bad || badHash || badRandom || disagree.length ? 1 : 0);

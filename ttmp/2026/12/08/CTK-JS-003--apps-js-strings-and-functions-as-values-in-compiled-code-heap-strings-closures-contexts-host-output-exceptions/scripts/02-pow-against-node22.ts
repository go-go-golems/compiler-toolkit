// 02-pow-against-node22.ts — runtime/conversions.rtq's Float64Pow (a port of V8 12.4's base::ieee754::pow) against
// node 22.23.5's Math.pow, bit for bit (any NaN equals any NaN): the special-value grid and `count` seeded random pairs
// of several kinds, run on WebAssembly. node 22.23.5 computes each pair twice, in a cold function and in a hot one that
// TurboFan has optimized, and the two must agree. With --fixture, writes apps/js/test/pow-node22.ts: the grid and the
// first 800 random pairs with node 22.23.5's results, for the test suite (whose host node may be another version).
//
// Usage: node --conditions=ctk-source scripts/02-pow-against-node22.ts [count] [--fixture]
// (node 22.23.5 at ~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node, or $NODE22)
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { imageModule, onWasm } from '../../../../../../apps/js/test/image-harness.ts';
import { rng } from '../../../../../../apps/js/test/rng.ts';

const args = process.argv.slice(2);
const count = Number(args.find(a => /^\d+$/.test(a)) ?? 100000);
const fixture = args.includes('--fixture');
const NODE22 = process.env['NODE22'] ?? `${homedir()}/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node`;

const dv = new DataView(new ArrayBuffer(8));
const bits = (x: number) => (dv.setFloat64(0, x, true), dv.getBigUint64(0, true));
const double = (b: bigint) => (dv.setBigUint64(0, b, true), dv.getFloat64(0, true));

// ---------------------------------------------------------------- the pairs
const XS = [0, -0, 1, -1, 0.5, -0.5, 2, -2, 3, -3, Infinity, -Infinity, NaN, 5e-324, -5e-324, 2.2250738585072014e-308, -2.2250738585072014e-308, 1.7976931348623157e308, -1.7976931348623157e308, 1 + 2 ** -52, 1 - 2 ** -53, -(1 + 2 ** -52), 10, 0.1, 1e300, 1e-300, 7, 1 / 3, Math.E, -10];
const YS = [0, -0, 1, -1, 0.5, -0.5, 2, -2, 3, -3, Infinity, -Infinity, NaN, 1 / 3, 2 ** 31, 2 ** 31 + 1, 2 ** 53, 2 ** 53 + 2, 2 ** 64, 2 ** 64 + 2 ** 12, 1e10, -1e10, 1e300, 5e-324, 1074, -1074, 1075, -1075, 1024, 1023, -1022, 0.1, 1.5, 2.5, -2.5, 1e-10, 4.5, -7];
const grid: [number, number][] = XS.flatMap(x => YS.map(y => [x, y] as [number, number]));

function randomPairs(seed: number, n: number): [number, number][] {
  const r = rng(seed);
  const u32 = () => r.int(2 ** 32) >>> 0;
  const anyDouble = () => double((BigInt(u32()) << 32n) | BigInt(u32()));
  const out: [number, number][] = [];
  while (out.length < n) {
    const kind = r.int(8);
    let x: number;
    let y: number;
    if (kind === 0) [x, y] = [r.next() * 100, (r.next() - 0.5) * 200];
    else if (kind === 1) [x, y] = [anyDouble(), anyDouble()];
    else if (kind === 2) [x, y] = [r.int(101) - 50, r.int(121) - 60];
    else if (kind === 3) [x, y] = [1 + (r.next() - 0.5) * 2 ** -r.int(53), (r.int(2) ? -1 : 1) * 2 ** (r.int(70))];
    else if (kind === 4) {
      // results near the subnormal range and below
      x = r.next() * 0.999 + 0.0005;
      y = (-(1022 + r.int(60)) / Math.log2(x)) * (1 + (r.next() - 0.5) * 1e-3);
    } else if (kind === 5) {
      // results near the overflow threshold
      x = 1 + r.next() * 1000;
      y = (1024 / Math.log2(x)) * (1 + (r.next() - 0.5) * 1e-6);
    } else if (kind === 6) [x, y] = [-(r.next() * 10), r.int(601) - 300];
    else [x, y] = [r.next() * 2 ** (r.int(2000) - 1000), (r.next() - 0.5) * 2 ** (r.int(20) - 10)];
    out.push([x, y]);
  }
  return out;
}
const random = randomPairs(20261208, count);
const pairs = [...grid, ...random];

// ---------------------------------------------------------------- node 22.23.5
const program = `
const lines = require('fs').readFileSync(0, 'utf8').trim().split('\\n');
const dv = new DataView(new ArrayBuffer(8));
const d = h => (dv.setBigUint64(0, BigInt('0x' + h), true), dv.getFloat64(0, true));
const b = x => (dv.setFloat64(0, x, true), dv.getBigUint64(0, true).toString(16));
const xs = lines.map(l => d(l.split(' ')[0])), ys = lines.map(l => d(l.split(' ')[1]));
function cold(x, y) { return Math.pow(x, y); }
function hot(x, y) { return x ** y; }
for (let i = 0; i < 200000; i++) hot(1.5 + (i & 7), (i & 15) - 7.5);
const out = [];
for (let i = 0; i < xs.length; i++) {
  const c = cold(xs[i], ys[i]), h = hot(xs[i], ys[i]);
  if (!Object.is(c, h)) out.push('DISAGREE ' + i);
  out.push(b(c));
}
process.stdout.write(out.join('\\n') + '\\n');
`;
const version = spawnSync(NODE22, ['--version'], { encoding: 'utf8' }).stdout.trim();
const res = spawnSync(NODE22, ['-e', program], { input: pairs.map(([x, y]) => `${bits(x).toString(16)} ${bits(y).toString(16)}`).join('\n') + '\n', encoding: 'utf8', maxBuffer: 1 << 28 });
const lines = res.stdout.trim().split('\n');
const disagree = lines.filter(l => l.startsWith('DISAGREE'));
const want = lines.filter(l => !l.startsWith('DISAGREE')).map(h => double(BigInt(`0x${h}`)));
console.log(`node ${version}: ${want.length} results, cold and hot disagree on ${disagree.length}`);

// ---------------------------------------------------------------- the port on WebAssembly
const run = onWasm(imageModule());
let bad = 0;
pairs.forEach(([x, y], i) => {
  const got = run.call('Float64Pow', [x, y]) as number;
  const same = Number.isNaN(got) ? Number.isNaN(want[i]) : Object.is(got, want[i]);
  if (!same && bad++ < 20) console.log(`DIFF pow(${x}, ${y}): port ${got}, node 22 ${want[i]}`);
});
console.log(`${pairs.length} pairs (${grid.length} grid, ${random.length} random, seed 20261208): ${bad} differ from node ${version}`);

if (fixture) {
  const sample = [...grid, ...random.slice(0, 800)];
  const hex = (x: number) => bits(x).toString(16).padStart(16, '0');
  const rows = sample.map(([x, y], i) => `  ['${hex(x)}', '${hex(y)}', '${hex(want[i])}'],`);
  const path = new URL('../../../../../../apps/js/test/pow-node22.ts', import.meta.url);
  writeFileSync(path, `// pow-node22.ts — Math.pow on node ${version} (V8 12.4's base::ieee754::pow), recorded by CTK-JS-003's
// scripts/02-pow-against-node22.ts --fixture: the special-value grid and 800 seeded random pairs, as the bits of x, y and
// x ** y. The tests' host node may be newer (V8 13 computes some powers differently), so conversions.test.ts checks
// Float64Pow against these values. Generated: do not edit.

export const POW_NODE22: [x: string, y: string, pow: string][] = [
${rows.join('\n')}
];
`);
  console.log(`wrote ${sample.length} pairs to ${path.pathname}`);
}
process.exit(bad || disagree.length ? 1 : 0);

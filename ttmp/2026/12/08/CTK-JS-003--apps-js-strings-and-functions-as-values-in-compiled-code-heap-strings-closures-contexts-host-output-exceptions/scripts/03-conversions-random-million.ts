// 03-conversions-random-million.ts — design-doc/01 §5.4's large random check of runtime/conversions.rtq, on WebAssembly
// against the host (and, for parseInt's implementation-defined radixes, against node 22.23.5 as well):
//   1. `doubles` random finite bit patterns: Float64ToString(x) === String(x), StringToFloat64 of it gives x back
//   2. `strings` random numeric strings (each double's toExponential/toFixed/toPrecision forms, exact midpoints between
//      neighbouring doubles and their nudges, long digit runs, hex/octal/binary, signs and whitespace): StringToNumber
//      against Number(s), ParseFloat against parseFloat(s)
//   3. `ints` random parseInt cases (every radix 2..36 and 0, prefixes, junk, up to 400 digits): against the host,
//      and against node 22.23.5 for all of them
// Each call starts the allocation space again (nothing is kept between calls).
//
// Usage: node --conditions=ctk-source scripts/03-conversions-random-million.ts [doubles] [strings] [ints]
// (defaults 1000000 200000 100000; node 22.23.5 at ~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node or $NODE22)
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { GLOBAL } from '../../../../../../apps/js/src/index.ts';
import { imageModule, onWasm, place } from '../../../../../../apps/js/test/image-harness.ts';
import { rng } from '../../../../../../apps/js/test/rng.ts';

const [nDoubles, nStrings, nInts] = [0, 1, 2].map(i => Number(process.argv[2 + i] ?? [1000000, 200000, 100000][i]));
const NODE22 = process.env['NODE22'] ?? `${homedir()}/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node`;
const dv = new DataView(new ArrayBuffer(8));
const bitsOf = (x: number) => (dv.setFloat64(0, x, true), dv.getBigUint64(0, true));
const doubleOf = (b: bigint) => (dv.setBigUint64(0, BigInt.asUintN(64, b), true), dv.getFloat64(0, true));

const run = onWasm(imageModule([], undefined, 64));
const top0 = run.global(GLOBAL.top);
const fresh = () => run.setGlobal(GLOBAL.top, top0);
const str = (s: string) => place(run, h => h.string(s));
const readStr = (t: unknown) => run.heap().readString(t as bigint);
const num = (t: unknown) => run.heap().read(t as bigint);
const show = (s: string) => JSON.stringify(s.length > 80 ? `${s.slice(0, 40)}…${s.slice(-40)}` : s);
let failures = 0;
const fail = (msg: string) => {
  if (failures++ < 30) console.log(`FAIL ${msg}`);
};

// ---------------------------------------------------------------- 1. doubles
{
  const r = rng(1000001);
  const u32 = () => r.int(2 ** 32) >>> 0;
  let n = 0;
  while (n < nDoubles) {
    const x = doubleOf((BigInt(u32()) << 32n) | BigInt(u32()));
    if (!Number.isFinite(x)) continue;
    n++;
    fresh();
    const t = run.call('Float64ToString', [x]);
    const s = readStr(t);
    if (s !== String(x)) fail(`Float64ToString(${String(x)}) = ${s}`);
    const back = run.call('StringToFloat64', [t]) as number;
    if (!Object.is(back, x) && !(x === 0 && back === 0)) fail(`StringToFloat64(${s}) = ${back}`);
  }
  console.log(`1. ${n} random bit patterns (seed 1000001): Float64ToString and back`);
}

// ---------------------------------------------------------------- 2. strings
const WHITE = ['\t', '\n', '\v', '\f', '\r', ' ', ' ', ' ', ' ', ' ', ' ', ' ', ' ', ' ', '　', '﻿'];
function midpoint(x: number): string {
  const b = bitsOf(x);
  const biased = Number(b >> 52n);
  const frac = b & ((1n << 52n) - 1n);
  const [m, e] = biased === 0 ? [frac, -1074] : [frac | (1n << 52n), biased - 1075];
  const m2 = 2n * m + 1n;
  const e2 = e - 1;
  return e2 >= 0 ? (m2 << BigInt(e2)).toString() : `${m2 * 5n ** BigInt(-e2)}e-${-e2}`;
}
{
  const r = rng(2000002);
  const u32 = () => r.int(2 ** 32) >>> 0;
  for (let k = 0; k < nStrings; k++) {
    let x = Math.abs(doubleOf((BigInt(u32()) << 32n) | BigInt(u32())));
    if (!Number.isFinite(x)) x = r.next();
    if (r.int(3) === 0) x = Math.abs(Number(`${r.int(1000000)}e${r.int(60) - 30}`));
    let s: string;
    switch (r.int(8)) {
      case 0:
        s = x.toExponential(r.int(21));
        break;
      case 1:
        s = x < 1e21 ? x.toFixed(r.int(60)) : String(x);
        break;
      case 2:
        s = x.toPrecision(1 + r.int(100));
        break;
      case 3:
      case 4: {
        const mid = x > 0 && x < 1.7976931348623157e308 ? midpoint(x) : '0';
        const [digits, exp = '0'] = mid.split('e');
        const nudge = r.int(3);
        s = nudge === 0 ? mid : nudge === 1 ? `${digits}1e${Number(exp) - 1}` : `${digits.slice(0, -1)}${Number(digits.at(-1)) - 1}e${exp}`;
        break;
      }
      case 5: {
        const n = 1 + r.int(r.int(2) ? 40 : 1200);
        let d = '';
        for (let i = 0; i < n; i++) d += String(r.int(10));
        const at = r.int(n + 1);
        s = `${d.slice(0, at)}.${d.slice(at)}e${r.int(800) - 400}`;
        break;
      }
      case 6:
        s = `0${r.pick(['x', 'X', 'o', 'O', 'b', 'B'])}${Math.floor(x % 2 ** 60).toString(r.pick([16, 8, 2]))}${r.int(4) ? '' : 'f'.repeat(r.int(40))}`;
        break;
      default:
        s = String(r.int(2 ** 31) - 2 ** 30);
    }
    if (r.int(4) === 0) s = (r.int(2) ? '-' : '+') + s;
    if (r.int(4) === 0) s = r.pick(WHITE) + s + r.pick(WHITE);
    if (r.int(10) === 0) s = s + r.pick(['x', '.', 'e', '1e', 'Infinity', ' 1', 'e+', '_']);
    fresh();
    const t = str(s);
    const a = num(run.call('StringToNumber', [t]));
    if (!Object.is(a, Number(s))) fail(`StringToNumber(${show(s)}) = ${a}, Number(s) ${Number(s)}`);
    const b = num(run.call('ParseFloat', [t]));
    if (!Object.is(b, parseFloat(s))) fail(`ParseFloat(${show(s)}) = ${b}, parseFloat ${parseFloat(s)}`);
  }
  console.log(`2. ${nStrings} random strings (seed 2000002): StringToNumber and ParseFloat against the host`);
}

// ---------------------------------------------------------------- 3. parseInt
{
  const r = rng(3000003);
  const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
  const cases: [string, number][] = [];
  for (let k = 0; k < nInts; k++) {
    const radix = r.int(8) === 0 ? r.pick([0, 0, 1, 37, -5, 2 ** 31 - 1]) : 2 + r.int(35);
    const base = radix >= 2 && radix <= 36 ? radix : 10;
    const n = 1 + r.int(r.int(3) ? 30 : 400);
    let s = '';
    for (let i = 0; i < n; i++) {
      const c = DIGITS[r.int(base)];
      s += r.int(2) ? c : c.toUpperCase();
    }
    if (r.int(4) === 0) s = '0'.repeat(1 + r.int(5)) + s;
    if (r.int(4) === 0) s = r.pick(['0x', '0X']) + s;
    if (r.int(3) === 0) s = r.pick(['-', '+']) + s;
    if (r.int(3) === 0) s = r.pick(WHITE) + s;
    if (r.int(3) === 0) s += r.pick(['z', '.5', 'e3', ' ', 'g', '9', '!']);
    cases.push([s, radix]);
  }
  const res = spawnSync(NODE22, ['-e', `const c = JSON.parse(require('fs').readFileSync(0, 'utf8')); process.stdout.write(JSON.stringify(c.map(([s, r]) => { const v = parseInt(s, r); return Object.is(v, -0) ? '-0' : String(v); })));`], { input: JSON.stringify(cases), encoding: 'utf8', maxBuffer: 1 << 28 });
  const want22 = JSON.parse(res.stdout) as string[];
  let host = 0;
  let node22 = 0;
  cases.forEach(([s, radix], i) => {
    fresh();
    const v = num(run.call('ParseInt', [str(s), radix]));
    if (!Object.is(v, parseInt(s, radix))) {
      host++;
      fail(`ParseInt(${show(s)}, ${radix}) = ${v}, the host ${parseInt(s, radix)}`);
    }
    if ((Object.is(v, -0) ? '-0' : String(v)) !== want22[i]) {
      node22++;
      fail(`ParseInt(${show(s)}, ${radix}) = ${v}, node 22.23.5 ${want22[i]}`);
    }
  });
  console.log(`3. ${nInts} random parseInt cases (seed 3000003): ${host} differ from the host ${process.version}, ${node22} from node 22.23.5`);
}
console.log(`${failures} failures`);
process.exit(failures ? 1 : 0);

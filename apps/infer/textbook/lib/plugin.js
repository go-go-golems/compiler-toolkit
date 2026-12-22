// lib/plugin.js: what the compiler has to be told about a new operator, and an operator that is told. For Chapter 18.
const N = require('book:lib/notation'), E = require('book:lib/emit'), { TACTICS, tune, sample } = require('book:lib/tuner'), { byRule } = require('book:lib/rule'), I = require('book:lib/ir4'); require('book:lib/library');
const PLUGINS = new Map();
//#region plugin
// a new operator: its type rule and its meaning go to the IR, its line
// of index notation to the generator, its tactics to the tuner
function plugin({ kind, type, meaning, line, tactics = [] }) {
  I.TYPE[kind] = type;
  I.MEANING[kind] = meaning;
  N.MORE[kind] = typeof line === 'string' ? () => line
    : (args, y, attrs) => line(attrs.k);
  PLUGINS.set(kind, { line, tactics });
}
//#endregion
const remove = (kind) => { delete N.MORE[kind]; PLUGINS.delete(kind); };
//#region maxpool
// of each square of 2 × 2 pixels, only the largest one is kept
const MAXPOOL = {
  kind: 'maxpool',
  type: ([[n, c, p, q]]) => [n, c, p / 2, q / 2],
  meaning: ([a]) => I.fill(MAXPOOL.type([a.shape]), ([n, c, p, q]) =>
    Math.max(...[[0, 0], [0, 1], [1, 0], [1, 1]].map(([i, j]) =>
      I.at(a, [n, c, 2 * p + i, 2 * q + j])))),
  line: 'y[n,c,p,q] = max(max(a[n,c,2*p,2*q], a[n,c,2*p,2*q+1]), '
    + 'max(a[n,c,2*p+1,2*q], a[n,c,2*p+1,2*q+1]))',
  tactics: [{ name: 'maxpool by hand', sizes: [{}],
    make: () => (kernel) => (kernel.of[0].is('maxpool')
      && kernel.of.length === 1 && kernel.shapes.a[3] % 8 === 0
      ? { parts: [{ key: `maxpool ${kernel.shapes.a}`,
          wasm: () => poolRows(kernel.shapes.a), args: ['y', 'a'],
          writes: 'y', text: kernel.text }] } : null) }],
};
//#endregion
//#region poolRows
// two rows, eight pixels at a time: the larger of the two rows, then
// the even columns against the odd ones
const place = (v) => ({ v, type: 'i32' });
const pick = (from) => ({ lanes: Array.from({ length: 16 }, (_, b) =>
  4 * (2 * (b >> 2) + from) + b % 4) });
const poolRows = ([N1, C, P, Q]) =>
  E.module('kernel', ['y', 'a'], (t, y, a) => {
    const { b, i, add, vec, loop } = t, row = 4 * Q;
    const load = (p, offset) => b['v128.load'](p, { offset, align: 2 });
    loop(i(0), i(N1 * C * P / 2), 1, [y, a].map(place), (_, two) => {
      const [o, f] = loop(i(0), i(Q / 8), 1, two.map(place), (_, [p, q]) => {
        const left = vec('max', load(q, 0), load(q, row));
        const right = vec('max', load(q, 16), load(q, row + 16));
        const even = b['v128.shuffle'](left, right, pick(0));
        const odd = b['v128.shuffle'](left, right, pick(1));
        b['v128.store'](p, vec('max', even, odd), { offset: 0, align: 2 });
        return [add(p, i(16)), add(q, i(32))];
      }, true);
      return [o, add(f, i(row))];       // the second row is done too
    }, true);
  });
//#endregion
//#region largest
// a channel stays if fewer than k others are larger. Whether one is
// larger: the difference times a huge number, but no more than 1
const LARGEST = {
  kind: 'largest',
  type: ([a]) => a,
  meaning: I.MEANING.largest,
  line: (k) => `y[n,c,p,q] = a[n,c,p,q] * min(1, max(0, ${k} - `
    + 'sum(d) min(1, 1e30 * max(0, a[n,d,p,q] - a[n,c,p,q]))))',
};
//#endregion
//#region choose
// kernels with an operator from a plugin are tuned, with the tactics
// of the compiler and those of the plugin. The others follow the rule
const chosen = new Map();
function choose(kernel) {
  const kinds = kernel.of.map((v) => v.kind).filter((k) => PLUGINS.has(k));
  if (!kinds.length) return byRule(kernel);
  const key = kernel.text + JSON.stringify(kernel.shapes);
  const own = kinds.flatMap((k) => PLUGINS.get(k).tactics);
  if (!chosen.has(key))
    chosen.set(key, tune(kernel, { tactics: [...own, ...TACTICS] }).winner);
  return chosen.get(key).choice;
}
//#endregion
module.exports = { plugin, remove, PLUGINS, MAXPOOL, LARGEST, poolRows, choose, chosen };

// 01-library-census.cjs — which library functions a probe driver calls, and with which regular expressions.
//
//   node 01-library-census.cjs <driver.js> [out.json]
//
// Replaces every function-valued own property of the built-in objects listed in TARGETS by a wrapper that counts its
// calls (and, for RegExp.prototype.exec / test and the String methods that take a pattern, records the pattern's
// source and flags), then requires the driver. The driver's own output still goes to stdout; the census goes to
// out.json (or stderr). Calls made by node's own module loader before and during `require` are counted too: they are
// left out: a call is counted only when its caller's file is not one of node's own (`node:…`), found from the stack.
// Regular-expression literals do not go through the RegExp constructor, so their sources are recorded at exec time.
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const driver = path.resolve(process.argv[2]);
const out = process.argv[3];

const TARGETS = {
  Object, 'Object.prototype': Object.prototype, Function: Function, 'Function.prototype': Function.prototype,
  Array, 'Array.prototype': Array.prototype, String, 'String.prototype': String.prototype,
  Number, 'Number.prototype': Number.prototype, Boolean: Boolean, 'Boolean.prototype': Boolean.prototype,
  Symbol, 'Symbol.prototype': Symbol.prototype, Math, JSON, Reflect,
  'RegExp.prototype': RegExp.prototype, Map: Map, 'Map.prototype': Map.prototype, Set: Set, 'Set.prototype': Set.prototype,
  'WeakMap.prototype': WeakMap.prototype, 'WeakSet.prototype': WeakSet.prototype, Date: Date, 'Date.prototype': Date.prototype,
  'Error.prototype': Error.prototype, Promise: Promise, 'Promise.prototype': Promise.prototype,
  globalThis: globalThis, console: console,
  'Uint8Array.prototype': Object.getPrototypeOf(Uint8Array.prototype),
  'TextEncoder.prototype': TextEncoder.prototype,
};
const apply = Reflect.apply, construct = Reflect.construct;
const counts = new Map();
let inside = false; // the census's own calls (Map.prototype.set, …) are not counted
const OrigError = Error;
/** the file of the function that called the counted built-in. captureStackTrace leaves out callerFile itself, so the
 * frames are: fromProgram, bump or noteRe, the wrapper or the constructor proxy's trap, then the caller: sites[3]. (The
 * first census took sites[2], the wrapper, whose file is this script, so no call was ever left out as node's own;
 * review of PR #41.) */
function callerFile() {
  const prep = OrigError.prepareStackTrace;
  const limit = OrigError.stackTraceLimit;
  OrigError.prepareStackTrace = (_, sites) => sites;
  OrigError.stackTraceLimit = 5;
  const holder = {};
  OrigError.captureStackTrace(holder, callerFile);
  const sites = holder.stack;
  OrigError.prepareStackTrace = prep;
  OrigError.stackTraceLimit = limit;
  const site = sites[3];
  return (site && site.getFileName()) || '';
}
const fromProgram = () => !callerFile().startsWith('node:');
const regexps = new Map();
let on = false;
const bump = k => {
  if (!on || inside) return;
  inside = true;
  if (!fromProgram()) return void (inside = false);
  counts.set(k, (counts.get(k) || 0) + 1);
  inside = false;
};
const noteRe = (where, re) => {
  if (!on || inside || !(re instanceof RegExp)) return;
  inside = true;
  if (!fromProgram()) return void (inside = false);
  const k = `${where} /${re.source}/${re.flags}`;
  regexps.set(k, (regexps.get(k) || 0) + 1);
  inside = false;
};
const PATTERN_METHODS = new Set(['replace', 'replaceAll', 'match', 'matchAll', 'split', 'search']);
const SKIP = new Set(['constructor']);
for (const [name, obj] of Object.entries(TARGETS)) {
  for (const key of Reflect.ownKeys(obj)) {
    if (SKIP.has(key)) continue;
    const d = Object.getOwnPropertyDescriptor(obj, key);
    if (!d || typeof d.value !== 'function' || !d.configurable && !d.writable) continue;
    const f = d.value;
    if (name === 'globalThis' && /^[A-Z]/.test(String(key))) continue; // constructors: counted through `new` below
    const label = `${name}.${typeof key === 'symbol' ? `[${key.description}]` : key}`;
    const isPattern = name === 'String.prototype' && PATTERN_METHODS.has(key);
    const isRe = name === 'RegExp.prototype';
    const w = {
      [key](...args) {
        bump(label);
        if (isPattern) noteRe(label, args[0]);
        if (isRe) noteRe(label, this);
        return new.target ? construct(f, args, new.target) : apply(f, this, args);
      },
    }[key];
    try {
      Object.defineProperty(w, 'name', { value: f.name });
      Object.defineProperty(w, 'length', { value: f.length });
      Object.defineProperty(obj, key, { ...d, value: w });
    } catch {}
  }
}
// constructors called with new (or as functions): Map, Set, Error, RegExp, Date, Array, Symbol, WeakMap, Promise
for (const C of ['Map', 'Set', 'WeakMap', 'WeakSet', 'Error', 'TypeError', 'RangeError', 'RegExp', 'Date', 'Array', 'Symbol', 'Promise', 'Object', 'String', 'Number', 'Boolean']) {
  const orig = globalThis[C];
  const P = new Proxy(orig, {
    construct(t, args, nt) { bump(`new ${C}`); const r = construct(t, args, nt === P ? t : nt); if (C === 'RegExp') noteRe('new RegExp', r); return r; },
    apply(t, self, args) { bump(`${C}()`); return apply(t, self, args); },
  });
  globalThis[C] = P;
}
on = true;
require(driver);
on = false;
const report = {
  driver: path.basename(driver),
  calls: Object.fromEntries([...counts].sort((a, b) => a[0].localeCompare(b[0]))),
  regexps: Object.fromEntries([...regexps].sort((a, b) => a[0].localeCompare(b[0]))),
};
const text = JSON.stringify(report, null, 1) + '\n';
if (out) fs.writeFileSync(out, text); else process.stderr.write(text);

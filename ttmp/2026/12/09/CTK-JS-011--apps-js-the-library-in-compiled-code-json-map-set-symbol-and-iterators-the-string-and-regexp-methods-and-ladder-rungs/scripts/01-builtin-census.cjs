// 01-builtin-census.cjs — which built-ins a ladder bundle uses, for CTK-JS-011's measurement.
//
//   node 01-builtin-census.cjs <bundle.js> [out.json]
//
// After CTK-JS-007's scripts/01-library-census.cjs, with three changes: it takes a bundle as the ladder makes it (the
// program is the bundle: every call from a file that is not node's own counts); it also counts reads of accessor
// properties (Map.prototype.size, RegExp.prototype.flags) and of the built-in objects themselves as globals (JSON,
// Symbol, Map, Set, Reflect, …), so that a global the program only reads (`typeof Symbol`) is listed; and it records
// the well-known symbols the program reads (`Symbol.iterator`, `Symbol.for`). Output: { calls: {label: count} }, the
// labels `<object>.<key>` as 02-missing.ts compares them with apps/js's built-in table.
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const file = path.resolve(process.argv[2]);
const out = process.argv[3];

const TARGETS = {
  Object, 'Object.prototype': Object.prototype, Function, 'Function.prototype': Function.prototype,
  Array, 'Array.prototype': Array.prototype, String, 'String.prototype': String.prototype,
  Number, 'Number.prototype': Number.prototype, Boolean, 'Boolean.prototype': Boolean.prototype,
  Symbol, 'Symbol.prototype': Symbol.prototype, Math, JSON, Reflect,
  RegExp, 'RegExp.prototype': RegExp.prototype, Map, 'Map.prototype': Map.prototype, Set, 'Set.prototype': Set.prototype,
  WeakMap, 'WeakMap.prototype': WeakMap.prototype, WeakSet, 'WeakSet.prototype': WeakSet.prototype, Date, 'Date.prototype': Date.prototype,
  Error, 'Error.prototype': Error.prototype, Promise, 'Promise.prototype': Promise.prototype,
  globalThis, console,
  '%ArrayIteratorPrototype%': Object.getPrototypeOf([][Symbol.iterator]()),
  '%StringIteratorPrototype%': Object.getPrototypeOf(''[Symbol.iterator]()),
  '%MapIteratorPrototype%': Object.getPrototypeOf(new Map().entries()),
  '%SetIteratorPrototype%': Object.getPrototypeOf(new Set().values()),
  '%IteratorPrototype%': Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]())),
};
const apply = Reflect.apply, construct = Reflect.construct;
const counts = new Map();
let inside = false;
const OrigError = Error;
function callerFile() {
  const prep = OrigError.prepareStackTrace, limit = OrigError.stackTraceLimit;
  OrigError.prepareStackTrace = (_, sites) => sites;
  OrigError.stackTraceLimit = 6;
  const holder = {};
  OrigError.captureStackTrace(holder, callerFile);
  const sites = holder.stack;
  OrigError.prepareStackTrace = prep;
  OrigError.stackTraceLimit = limit;
  // sites[0] is bump, sites[1] the wrapper or getter, sites[2] its caller
  return (sites[2] && sites[2].getFileName()) || '';
}
let on = false;
const bump = k => {
  if (!on || inside) return;
  inside = true;
  if (callerFile() === file) counts.set(k, (counts.get(k) || 0) + 1);
  inside = false;
};
const keyText = key => (typeof key === 'symbol' ? `[${key.description}]` : key);
const SKIP = new Set(['constructor', 'prototype', 'length', 'name', 'caller', 'arguments']);
for (const [name, obj] of Object.entries(TARGETS)) {
  for (const key of Reflect.ownKeys(obj)) {
    if (SKIP.has(key)) continue;
    const d = Object.getOwnPropertyDescriptor(obj, key);
    if (!d || !d.configurable) continue;
    const label = `${name}.${keyText(key)}`;
    try {
      if (typeof d.value === 'function' && !(name === 'globalThis' && /^[A-Z]/.test(String(key)))) {
        const f = d.value;
        const w = { [key](...args) { bump(label); return new.target ? construct(f, args, new.target) : apply(f, this, args); } }[key];
        Object.defineProperty(w, 'name', { value: f.name });
        Object.defineProperty(w, 'length', { value: f.length });
        Object.defineProperty(obj, key, { ...d, value: w });
      } else if (d.get) {
        const g = d.get;
        Object.defineProperty(obj, key, { ...d, get() { bump(label); return apply(g, this, []); } });
      } else if ('value' in d) {
        // a global constructor or object, or a constant (Symbol.iterator, Number.MAX_SAFE_INTEGER): its reads
        const v = d.value;
        Object.defineProperty(obj, key, { configurable: true, enumerable: d.enumerable, get() { bump(label); return v; }, set(x) { Object.defineProperty(obj, key, { ...d, value: x }); } });
      }
    } catch {}
  }
}
on = true;
require(file);
on = false;
const report = { bundle: path.basename(file), calls: Object.fromEntries([...counts].sort((a, b) => a[0].localeCompare(b[0]))) };
const text = JSON.stringify(report, null, 1) + '\n';
if (out) fs.writeFileSync(out, text); else process.stderr.write(text);

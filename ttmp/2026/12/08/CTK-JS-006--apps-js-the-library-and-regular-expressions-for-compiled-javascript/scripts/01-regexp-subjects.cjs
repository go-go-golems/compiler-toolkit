#!/usr/bin/env node
// 01-regexp-subjects.cjs — the census patterns with the subjects the ladder's packages run them on.
//
//   node 01-regexp-subjects.cjs <census dir> <ladder node_modules> <drivers dir> <out.json>
//
// Reads every regular expression of CTK-JS-007's census (`<probe>.json`'s `regexps`: "<method> /<source>/<flags>"),
// then runs each ladder driver (apps/js/ladder/drivers/<rung>.js, requiring the packages from the ladder's
// node_modules, React's alias as manifest.json names it) in a fresh vm context of this process with RegExp's methods
// wrapped, and records for each (source, flags) the subjects it was run on with the start position (lastIndex for g
// and y, else 0). Run it with the pinned node 22.23.5, the engine apps/js reproduces. Subjects longer than 4096 code
// units are cut to 4096 (still a subject; the test runs every start position on its own run of node anyway).
//
// Output: { patterns: [{ source, flags, packages: [...], subjects: [{ s, at }] }] }, sorted, deterministic.

'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const [censusDir, modules, driversDir, out] = process.argv.slice(2).map(p => path.resolve(p));
if (!out) {
  console.error('usage: 01-regexp-subjects.cjs <census dir> <node_modules> <drivers dir> <out.json>');
  process.exit(2);
}

const patterns = new Map(); // key source\0flags -> { source, flags, packages:Set, subjects: Map(key -> {s, at}) }
const key = (source, flags) => `${source}\u0000${flags}`;
function entry(source, flags) {
  let e = patterns.get(key(source, flags));
  if (!e) patterns.set(key(source, flags), (e = { source, flags, packages: new Set(), subjects: new Map() }));
  return e;
}

// ---- the census's patterns
for (const f of fs.readdirSync(censusDir).filter(f => f.endsWith('.json')).sort()) {
  const probe = f.replace(/\.json$/, '');
  const j = JSON.parse(fs.readFileSync(path.join(censusDir, f), 'utf8'));
  for (const k of Object.keys(j.regexps ?? {})) {
    const m = /^(\S+(?: \S+)?) \/([\s\S]*)\/([a-z]*)$/.exec(k);
    if (!m) throw new Error(`census key not understood: ${k.slice(0, 80)}`);
    entry(m[2], m[3]).packages.add(probe);
  }
}

// ---- the subjects, from the ladder's drivers
// the ladder bundles with process.env.NODE_ENV defined as production (ladder.ts)
process.env.NODE_ENV = 'production';
const MAX = 4096;
let current = '';
const P = RegExp.prototype;
const original = { exec: P.exec };
function record(re, s) {
  if (typeof s !== 'string') return;
  const e = entry(re.source, re.flags);
  e.packages.add(current);
  const at = re.global || re.sticky ? Math.min(re.lastIndex, s.length) : 0;
  const cut = s.length > MAX ? s.slice(0, MAX) : s;
  const k = `${at}\u0000${cut}`;
  if (!e.subjects.has(k) && e.subjects.size < 200) e.subjects.set(k, { s: cut, at: Math.min(at, cut.length) });
}
// exec is what test, match, replace, split and search call once RegExp.prototype is modified (V8 then leaves its fast
// paths); the Symbol methods are wrapped too, to see the string before any exec
P.exec = function (s) {
  record(this, String(s));
  return original.exec.call(this, s);
};
for (const sym of [Symbol.replace, Symbol.split, Symbol.match, Symbol.matchAll, Symbol.search]) {
  const f = P[sym];
  P[sym] = function (s, ...rest) {
    record(this, String(s));
    return f.call(this, s, ...rest);
  };
}
const OrigRegExp = RegExp;

const manifest = JSON.parse(fs.readFileSync(path.join(driversDir, '..', 'manifest.json'), 'utf8'));
const origResolve = Module._resolveFilename;
for (const rung of manifest.rungs) {
  current = rung.name === 'fast-deep-equal' ? 'deep-equal' : rung.name;
  const alias = rung.alias ?? {};
  Module._resolveFilename = function (request, parent, ...rest) {
    if (alias[request]) return path.join(modules, alias[request]);
    if (!request.startsWith('.') && !request.startsWith('/') && !request.startsWith('node:')) {
      try {
        return origResolve.call(this, request, { ...parent, paths: [modules] }, ...rest);
      } catch {}
    }
    return origResolve.call(this, request, parent, ...rest);
  };
  for (const k of Object.keys(require.cache)) if (k.startsWith(modules)) delete require.cache[k];
  const log = console.log;
  console.log = () => {};
  try {
    // the drivers are .js files under a "type": "module" package, written as CommonJS: compiled as a CommonJS module
    const file = path.join(driversDir, `${rung.name}.js`);
    const m = new Module(file, module);
    m.filename = file;
    m.paths = [modules];
    m._compile(fs.readFileSync(file, 'utf8'), file);
  } finally {
    console.log = log;
    Module._resolveFilename = origResolve;
  }
  // a regexp the packages made with new RegExp is found through its executions; one never executed is in the census
  void OrigRegExp;
}

const list = [...patterns.values()]
  .map(e => ({ source: e.source, flags: e.flags, packages: [...e.packages].sort(), subjects: [...e.subjects.values()].sort((a, b) => (a.s < b.s ? -1 : a.s > b.s ? 1 : a.at - b.at)) }))
  .sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : a.flags < b.flags ? -1 : a.flags > b.flags ? 1 : 0));
fs.writeFileSync(out, JSON.stringify({ node: process.version, made: '01-regexp-subjects.cjs', patterns: list }, null, 1) + '\n');
console.log(`${list.length} patterns, ${list.filter(p => p.subjects.length).length} with subjects, ${list.reduce((n, p) => n + p.subjects.length, 0)} subjects`);

// 01-native-compile-phases.ts — CTK-JS-016 design evidence: where a whole program's native compile spends its time.
//
//   node --conditions=ctk-source --stack-size=4000 01-native-compile-phases.ts (RUNG | FILE.js) [--no-ics] [--out FILE.json] [--no-cc]
//
// RUNG is a ladder rung (apps/js/ladder/manifest.json: the bundle is made as the ladder makes it); FILE.js a program.
// The program is captured under node v22.23.5, translated, compiled whole (with inline caches unless --no-ics), run
// through mid's optimizer (as runWhole does once per program), then through compileMid (x86-64 on this machine) under
// tk.instruments.time(), and assembled and linked with cc as compileToSo does. It prints a summary and writes a JSON
// record (--out): the stages' milliseconds, the toolkit passes by self time, and — when the backend carries the scratch
// instrumentation of 02-prof-instrumentation.patch (globalThis.__ctkProf) — the register allocator's and emitter's
// steps per function. Without the patch those per-function fields are empty.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compileMid } from '@go-go-golems/ctk-backend';
import { WASM3, optimizeMid } from '@go-go-golems/ctk-mid';
import { buildRuntime, hostTarget, linkArgs } from '@go-go-golems/ctk-wasm/native';
import { capture, compileWhole, importProgram, translate } from '@go-go-golems/ctk-js';
import { bundle } from '../../../../../../apps/js/ladder/ladder.ts';
import { fetchLadder, MANIFEST } from '../../../../../../apps/js/ladder/fetch.ts';

const args = process.argv.slice(2);
const opt = (n: string): string | undefined => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const what = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--out')!;
const ics = !args.includes('--no-ics');
const work = mkdtempSync(join(tmpdir(), 'ctk-js-016-'));
const ms = (t0: number) => Math.round(performance.now() - t0);

let file = what;
const rung = MANIFEST.rungs.find(r => r.name === what);
if (rung) file = bundle(rung, fetchLadder({ offline: false }), work);

const prof = { total: {} as Record<string, number>, cur: null as Record<string, number> | null, fns: [] as { name: string; rec: Record<string, number> }[] };
const stages: Record<string, number> = {};
let t = performance.now();
const c = capture(file, { timeout: 300000 });
if (c.status !== 0) throw new Error(`node exited with ${c.status}: ${c.stderr.slice(0, 400)}`);
stages.capture = ms(t);
t = performance.now();
const { module, skipped } = translate(importProgram(c.listing, readFileSync(file, 'utf8')));
stages.translate = ms(t);
t = performance.now();
const p = compileWhole(module, { ics });
stages.compileWhole = ms(t);
if (p.rejected.size || skipped.length) console.error(`note: ${p.rejected.size} functions refused, ${skipped.length} not translated`);
const wholeValues = p.ir.fns.reduce((n, f) => n + f.size, 0);
// every toolkit pass on one function: its name, the function, the function's size before the pass, the self time
const perFn: { pass: string; fn: string; size: number; self: number }[] = [];
const sizes = new WeakMap<object, number>();
const perFnInst = {
  before: (e: { kind: string; target: unknown }) => void (e.kind === 'pass' || e.kind === 'rules' ? sizes.set(e.target as object, (e.target as { size: number }).size) : 0),
  after: (e: { kind: string; name: string; target: unknown; self: number }) => {
    if (e.kind !== 'pass' && e.kind !== 'rules') return;
    const f = e.target as { name: string };
    perFn.push({ pass: e.name, fn: f.name, size: sizes.get(f) ?? 0, self: Math.round(e.self * 100) / 100 });
  },
};
const optTimer = tk.instruments.time();
t = performance.now();
const ir = p.ir.clone();
tk.instrument([optTimer, perFnInst], () => optimizeMid(ir));
stages.optimizeMid = ms(t);
const optPerFn = perFn.splice(0);
const midValues = ir.fns.reduce((n, f) => n + f.size, 0);
const midFns = ir.fns.length;

(globalThis as unknown as { __ctkProf: typeof prof }).__ctkProf = prof;
const timer = tk.instruments.time();
const times: Record<string, number> = {};
t = performance.now();
const compiled = tk.instrument([timer, perFnInst], () => compileMid(p.shell, ir.clone(), { target: hostTarget(), features: WASM3 }, times));
stages.compileMid = ms(t);
(globalThis as unknown as { __ctkProf?: unknown }).__ctkProf = undefined;
const asm = join(work, 'program.s'),
  so = join(work, 'program.so');
writeFileSync(asm, compiled.asm);
if (!args.includes('--no-cc')) {
  const lib = join(work, 'lib');
  buildRuntime(lib);
  t = performance.now();
  execFileSync(process.env.CC || 'cc', linkArgs(asm, so, lib), { stdio: ['ignore', 'inherit', 'inherit'] });
  stages.cc = ms(t);
}

const passes = [...timer.passes.values()].sort((a, b) => b.self - a.self).slice(0, 25).map(x => ({ name: x.name, runs: x.runs, self: Math.round(x.self), ms: Math.round(x.ms) }));
const fns = prof.fns.map(f => ({ name: f.name, ...Object.fromEntries(Object.entries(f.rec).map(([k, v]) => [k, Math.round(v * 100) / 100])) }));
const record = {
  program: what,
  ics,
  host: `${process.platform}-${process.arch}`,
  midFunctions: midFns,
  /** values of the whole program's mid before mid's optimizer, and after it (what the backend takes) */
  wholeValues,
  midValues,
  machineFunctions: compiled.stats.length,
  machineValues: compiled.stats.reduce((n, s) => n + s.values, 0),
  asmBytes: compiled.asm.length,
  soBytes: args.includes('--no-cc') ? null : statSync(so).size,
  stages,
  compileMidLaps: Object.fromEntries(Object.entries(times).map(([k, v]) => [k, Math.round(v)])),
  backendTotals: Object.fromEntries(Object.entries(prof.total).map(([k, v]) => [k, Math.round(v)])),
  passes,
  optPasses: [...optTimer.passes.values()].sort((a, b) => b.self - a.self).slice(0, 25).map(x => ({ name: x.name, runs: x.runs, self: Math.round(x.self), ms: Math.round(x.ms) })),
  fns,
  /** every function pass of optimizeMid and of compileMid on each function, with the function's size before it */
  optPerFn,
  backendPerFn: perFn,
};
console.log(JSON.stringify({ ...record, fns: undefined, optPerFn: undefined, backendPerFn: undefined, passes: passes.slice(0, 12), optPasses: record.optPasses.slice(0, 12) }, null, 1));
const top = [...fns].sort((a, b) => ((b as Record<string, number>)['x64.allocate'] ?? 0) - ((a as Record<string, number>)['x64.allocate'] ?? 0)).slice(0, 12);
for (const f of top) console.log(JSON.stringify(f));
const out = opt('--out');
if (out) writeFileSync(out, JSON.stringify(record, null, 1));

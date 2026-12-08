// gcc-torture.ts — GCC's C torture execution tests (gcc.c-torture/execute/*.c) compiled by ctk-c with its C
// library and run on the interpreter and/or natively (corpus.ts). A test passes when it exits with 0; it reports
// a wrong result by calling abort(), and some by exit(1). wasi-libc's abort is __builtin_trap(): the run ends with
// `wasm trap: unreachable` and exit status 134, which counts as abort here (so would a test's own __builtin_trap or
// __builtin_unreachable, when reached).
// The corpus is untrusted input: read and compiled, never executed or copied.
//
// Each test's DejaGnu directives decide whether it applies to us (wasm32, hosted, ILP32): dg-require-effective-target,
// dg-skip-if, dg-do run { target … } are evaluated against the target wasm32-unknown-wasi and the effective targets
// below; tests that do not apply are counted as "not for this target". -D options of dg-options are passed on, and
// -fwrapv and -fno-strict-overflow as ctk-c's -fwrapv (CTK-015 phase 3: signed arithmetic has `nsw` without it).
//
// Outcomes: pass; abort (the test found a wrong value: wrong code, or a library bug); wrong exit code; trap (a wasm
// trap: out of bounds, division by zero, unreachable, call_indirect type mismatch); undefined behaviour (the interpreter's
// UBError: the test breaks a fact C gives, e.g. signed overflow on ILP32); timeout; crash (the host died);
// engine error (the native backend could not compile the module); compile errors split into unsupported features
// (ctk-c says so), GCC-only (needs GCC's optimizer: link_error), and other.
//
// Known undefined behaviour (KNOWN_UB below, CTK-015 phase 3): tests that break a fact C gives, each with its evidence
// (gcc's UBSan message, or the C11 clause), on the engines that check facts (the interpreter). A listed test counts on
// such an engine only when its run ends in a UBError; one that passes there, or fails another way, is stale and
// reported, so the list cannot outlive its reason; an unlisted UBError is a failure like any other. Each engine's
// `counted` line (passes + listed tests that raised UBError, and the stale entries) is what the gates compare.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--engines interp,native,rv32emu,v8] [--jobs 4] [--dir DIR]
//        [--work DIR] [--out FILE.json] [--compile-only] [--list KIND] [--list-items] [names…]
//
// For tools/gate (and gated), the job contract of apps/wasm's items.ts: an item is a test on an engine,
// `<engine>/<test>` keyed by the engine, a pass when it passes or is listed and raised UBError there (the engine's
// `counted`), a failure otherwise (compile errors and stale entries included); a test not for this target is a `skip`
// line (never listed). A listed test is also the item `<engine>/known-ub/<test>`, keyed `<engine>/known-ub`: a pass
// when it raised UBError, a failure when the entry is stale. GATED_ITEMS runs only the tests those items name (each
// compiled once for every engine), GATED_RESULTS gets the lines as the runs end; --list-items prints the items.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Items, printItems } from '@go-go-golems/ctk-wasm/items';
import { compileAll, itemOutcome, outcomeOf, runEngine, tally, THIRD_PARTY } from './corpus.ts';
import type { Compiled, Engine, Outcome, Program, RunResult } from './corpus.ts';

const argv = process.argv.slice(2);
const opt = (f: string, d: string) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : d);
const dir = opt('--dir', join(THIRD_PARTY, 'gcc-torture/gcc/testsuite/gcc.c-torture/execute'));
const work = opt('--work', join(tmpdir(), 'ctk-gcc-torture'));
const out = opt('--out', join(work, 'results.json'));
const jobs = Math.min(4, Number(opt('--jobs', '4')));
// native only unless asked for (the user, 2026-12-07); KNOWN_UB's tests raise UBError on the interpreter alone
const engines = (argv.includes('--compile-only') ? '' : opt('--engines', 'native')).split(',').filter(Boolean) as Engine[];
const valued = new Set(['--dir', '--work', '--out', '--jobs', '--engines', '--list']);
const names = argv.filter((a, i) => !a.startsWith('--') && !valued.has(argv[i - 1]));

// ------------------------------------------------------------------ known undefined behaviour
/** the tests that have undefined behaviour mid's facts expose: the engines where it shows, and the evidence */
export const KNOWN_UB: Record<string, { engines: Engine[]; evidence: string }> = {
  'arith-rand': {
    engines: ['interp'],
    evidence: "gcc -fsanitize=undefined: arith-rand.c:86:18: runtime error: negation of -2147483648 cannot be represented in type 'int'",
  },
  'arith-rand-ll': {
    engines: ['interp'],
    evidence: "gcc -fsanitize=undefined: arith-rand-ll.c:86:18: runtime error: negation of -2147483648 cannot be represented in type 'int'",
  },
  'loop-3b': {
    engines: ['interp'],
    evidence: "gcc -fsanitize=undefined: loop-3b.c:18:7: runtime error: signed integer overflow: 1073741820 * 4 cannot be represented in type 'int'",
  },
  '20030316-1': {
    engines: ['interp'],
    evidence:
      "0x40000000 + 0x40000000 in long, which has 32 bits on wasm32; the same sum in 32 bits (volatile int j = 0x40000000; 0x40000000 + j) under gcc -fsanitize=undefined: signed integer overflow: 1073741824 + 1073741824 cannot be represented in type 'int'",
  },
  '920922-1': {
    engines: ['interp'],
    evidence: 'C11 6.5.6p8: p + a, a = 128, from &x + 1 of a single unsigned long: a pointer outside its object (UBSan does not check this)',
  },
  'ptr-arith-1': {
    engines: ['interp'],
    evidence: 'C11 6.5.6p8: &s[i + 3 - 1] is s + 14 of the 13-byte "abcdefghijkl": a pointer outside its object (UBSan does not check this)',
  },
  'return-addr': {
    engines: ['interp'],
    evidence:
      'C11 6.5.6p8: p - 1 points before its object; the test\'s own comment: "The expressions are undefined because they form an address prior to the beginning of the object"',
  },
};

// ------------------------------------------------------------------ DejaGnu directives
const TARGET = 'wasm32-unknown-wasi';
/** effective-target keywords that hold for ctk-c (wasm32, hosted, ILP32 with 64-bit long long and double) */
const EFFECTIVE: Record<string, boolean> = {
  int32plus: true, int32: true, longlong64: true, double64plus: true, double64: true, stdint_types: true,
  c99_runtime: true, run_expensive_tests: true, indirect_calls: true, fileio: true, size20plus: true, size32plus: true,
  ptr32plus: true, ilp32: true, wchar: true, unwrapped: true, signal: false, freestanding: false,
  label_values: false, trampolines: false, indirect_jumps: false, untyped_assembly: false, return_address: false,
  mmap: false, int128: false, dfp: false, dfprt: false, alias: false, weak: false, lp64: false, fpic: false,
  nonpic: true, newlib_nano_io: false, vxworks_kernel: false, nvptx_softstack: false, ia32: false,
};

/** a selector `{ a b }`, `! x`, `x && y`, globs (target triples) and effective-target keywords */
function selects(sel: string): boolean {
  const toks = sel.match(/\{|\}|!|&&|\|\||"[^"]*"|[^\s{}!"]+/g) ?? [];
  let i = 0;
  const atom = (): boolean => {
    const t = toks[i++];
    if (t === '!') return !atom();
    if (t === '{') {
      let v = false;
      while (i < toks.length && toks[i] !== '}') v = expr() || v;
      i++;
      return v;
    }
    const w = t.replace(/^"|"$/g, '');
    if (w.includes('-') || w.includes('*')) return new RegExp(`^${w.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`).test(TARGET);
    return EFFECTIVE[w] ?? false;
  };
  const expr = (): boolean => {
    let v = atom();
    while (toks[i] === '&&' || toks[i] === '||') {
      const op = toks[i++];
      const r = atom();
      v = op === '&&' ? v && r : v || r;
    }
    return v;
  };
  return expr();
}

/** the brace groups after a directive: `{ a } { b }` → ['a', 'b'], and quoted strings as groups of their own */
function groups(s: string): string[] {
  const g: string[] = [];
  let i = 0;
  while (i < s.length) {
    if (s[i] === '{') {
      let d = 0,
        j = i;
      for (; j < s.length; j++) {
        if (s[j] === '{') d++;
        else if (s[j] === '}' && --d === 0) break;
      }
      g.push(s.slice(i + 1, j).trim());
      i = j + 1;
    } else if (s[i] === '"') {
      const j = s.indexOf('"', i + 1);
      g.push(s.slice(i + 1, j < 0 ? s.length : j));
      i = j < 0 ? s.length : j + 1;
    } else i++;
  }
  return g;
}

interface Plan {
  /** why the test is not for this target, or null */
  skip: string | null;
  defines: Record<string, string>;
  wrapv: boolean;
}

function plan(text: string): Plan {
  const defines: Record<string, string> = {};
  let skip: string | null = null;
  let wrapv = false;
  for (const m of text.matchAll(/\{\s*(dg-[a-z-]+)(.*?)\}\s*\*\//gs)) {
    const [, d, rest] = m;
    const g = groups(rest);
    if (d === 'dg-require-effective-target') {
      const t = rest.trim().split(/\s+/)[0];
      if (!(EFFECTIVE[t] ?? false)) skip ??= `requires ${t}`;
    } else if (d === 'dg-do') {
      const tm = rest.match(/target\s+(\S+|\{.*\})/);
      if (tm && !selects(tm[1])) skip ??= `dg-do run { target ${tm[1]} }`;
    } else if (d === 'dg-skip-if') {
      // dg-skip-if "msg" { targets } { include-options } { exclude-options }: ctk-c has no options, so a skip
      // that names options (other than "*") does not apply
      const [msg, sel, inc] = g;
      const opts = inc === undefined ? '*' : inc.replace(/"/g, '').trim();
      if (sel !== undefined && selects(`{ ${sel} }`) && (opts === '*' || opts === '')) skip ??= `skip-if: ${msg}`;
    } else if (d === 'dg-options' || d === 'dg-additional-options') {
      const tm = rest.match(/target\s+(\S+|\{.*\})/);
      if (tm && !selects(tm[1])) continue;
      for (const o of (g[0] ?? '').matchAll(/-D(\w+)(?:=(\S+))?/g)) defines[o[1]] = o[2] ?? '1';
      if (/(^|\s)-f(wrapv|no-strict-overflow)(\s|$)/.test((g[0] ?? '').replace(/"/g, ''))) wrapv = true;
    }
  }
  return { skip, defines, wrapv };
}

// ------------------------------------------------------------------ the run
let files = readdirSync(dir).filter(f => f.endsWith('.c')).sort();
if (names.length) files = files.filter(f => names.some(n => f.startsWith(n)));
const plans = new Map<string, Plan>();
const applicable: Program[] = [];
const skipped: Record<string, string> = {};
for (const f of files) {
  const name = f.replace(/\.c$/, '');
  const p = plan(readFileSync(join(dir, f), 'latin1'));
  plans.set(name, p);
  if (p.skip) skipped[name] = p.skip;
  else applicable.push({ name, file: join(dir, f), defines: p.defines, wrapv: p.wrapv });
}
const listed = (name: string, engine: Engine) => !!KNOWN_UB[name]?.engines.includes(engine);
/** an engine's items of a test: the run, and the known-UB entry of a listed one */
const itemsOf = (engine: Engine, name: string) => [`${engine}/${name}`, ...(listed(name, engine) ? [`${engine}/known-ub/${name}`] : [])];
if (argv.includes('--list-items')) {
  printItems(engines.flatMap(e => applicable.flatMap(p => itemsOf(e, p.name))));
  process.exit(0);
}
const items = Items.fromEnv();
items.unknown(
  [...engines.flatMap(e => applicable.flatMap(p => itemsOf(e, p.name))), ...engines.flatMap(e => Object.keys(skipped).map(n => `${e}/${n}`))],
  i => (i.includes('/known-ub/') ? i.split('/').slice(0, 2).join('/') : i.split('/')[0]!),
);
const wants = (engine: Engine, name: string) => itemsOf(engine, name).some(i => items.wants(i));
// --compile-only runs no engine (and has no items): every applicable test is compiled, for its refusals
const progs = engines.length ? applicable.filter(p => engines.some(e => wants(e, p.name))) : applicable;
// the tests not for this target: skipped, on every engine
for (const e of engines) for (const [n, why] of Object.entries(skipped)) items.record({ item: `${e}/${n}`, key: e, outcome: 'skip', ms: 0, error: `not for this target: ${why}` });
console.error(`${files.length} tests, ${applicable.length} for this target; compiling ${progs.length}`);
const mods = compileAll(progs, work, { stackSize: 1 << 20, progress: n => n % 200 === 0 && n && process.stderr.write(`  compiled ${n}/${progs.length}\n`) });

/** compile errors by cause */
function compileKind(msg: string): Outcome {
  if (/^internal:/.test(msg)) return { kind: 'compile error', detail: `ctk-c crashed: ${msg}` };
  if (/undefined reference to 'link_error'/.test(msg)) return { kind: 'compile error', detail: `GCC-only (needs optimization to remove link_error): ${msg}` };
  if (/not supported|unsupported|will never be supported|unknown builtin/.test(msg)) return { kind: 'compile error', detail: `unsupported: ${msg}` };
  return { kind: 'compile error', detail: `other: ${msg}` };
}

const results: Record<string, Record<string, Outcome>> = {};
for (const m of mods) results[m.name] = { compile: m.error === null ? { kind: 'pass', detail: '' } : compileKind(m.error) };

/** a run judged: a pass exits with 0 */
function judge(m: Compiled, r: RunResult | null): Outcome {
  let o = m.error !== null ? results[m.name].compile : outcomeOf(m, r);
  if (o?.kind === 'trap' && o.detail === 'wasm trap: unreachable') o = { kind: 'abort', detail: o.detail };
  if (o) return o;
  if (r!.code === 0) return { kind: 'pass', detail: '' };
  if (r!.code === 134) return { kind: 'abort', detail: (r!.stdout + r!.stderr).split('\n')[0] };
  return { kind: 'wrong exit code', detail: `exit ${r!.code} ${(r!.stdout + r!.stderr).split('\n')[0]}` };
}

for (const engine of engines) {
  console.error(`running on ${engine}`);
  const mine = mods.filter(m => wants(engine, m.name));
  await runEngine(engine, mine, name => [name], {
    jobs,
    work,
    timeout: { interp: 60000, native: 20000, rv32emu: 60000, v8: 30000 },
    onResult: (m, r, ms) => {
      const o = judge(m, r);
      results[m.name][engine] = o;
      const why = `${o.kind}${o.detail ? `: ${o.detail}` : ''}`;
      if (listed(m.name, engine)) {
        // counted when it raised UBError there; stale otherwise, in both of its items
        const ub = o.kind === 'undefined behaviour';
        const stale = ub ? {} : { error: `STALE: listed as undefined behaviour on ${engine}, but ${why}` };
        items.record({ item: `${engine}/${m.name}`, key: engine, outcome: ub ? 'pass' : 'fail', ms, ...stale });
        items.record({ item: `${engine}/known-ub/${m.name}`, key: `${engine}/known-ub`, outcome: ub ? 'pass' : 'fail', ms, ...stale });
      } else {
        const outcome = itemOutcome(o);
        items.record({ item: `${engine}/${m.name}`, key: engine, outcome, ms, ...(outcome === 'pass' ? {} : { error: why }) });
      }
    },
  });
}

// what each engine counts: passes, and listed tests that raised UBError there; a listed test that did not is stale
const counted: Record<string, { passes: number; knownUB: string[]; stale: string[]; counted: number }> = {};
for (const engine of engines) {
  const c = { passes: 0, knownUB: [] as string[], stale: [] as string[], counted: 0 };
  for (const m of mods) {
    const o = results[m.name][engine];
    if (!o) continue; // not asked for on this engine
    const listed = KNOWN_UB[m.name]?.engines.includes(engine);
    if (listed && o.kind === 'undefined behaviour') c.knownUB.push(m.name);
    else if (listed) c.stale.push(m.name);
    else if (o.kind === 'pass') c.passes++;
  }
  c.counted = c.passes + c.knownUB.length;
  counted[engine] = c;
}

writeFileSync(out, JSON.stringify({ dir, engines, skipped, counted, knownUB: KNOWN_UB, results }, null, 1));
console.log(`gcc torture execute: ${files.length} tests, ${Object.keys(skipped).length} not for this target, ${progs.length} compiled (details: ${out})`);
const notFor: Record<string, number> = {};
for (const why of Object.values(skipped)) notFor[why] = (notFor[why] ?? 0) + 1;
console.log(`not for this target: ${JSON.stringify(notFor)}`);
const cause = (o: Outcome) => (o.kind === 'compile error' ? `compile error (${o.detail.split(':')[0]})` : o.kind);
const compileOutcomes = mods.map(m => results[m.name].compile);
console.log(`\ncompile: ${compileOutcomes.filter(o => o.kind === 'pass').length} compiled  ${JSON.stringify(tally(compileOutcomes.map(o => ({ kind: cause(o) as Outcome['kind'], detail: '' }))))}`);
const list = opt('--list', '');
for (const engine of engines) {
  const os = mods.map(m => results[m.name][engine]).filter(o => o);
  console.log(`\n${engine}: ${os.filter(o => o.kind === 'pass').length} pass  ${JSON.stringify(tally(os.map(o => ({ kind: cause(o) as Outcome['kind'], detail: '' }))))}`);
  const c = counted[engine];
  console.log(`counted ${engine}: ${c.counted} stale ${c.stale.length} (${c.passes} pass + ${c.knownUB.length} listed undefined behaviour)`);
  for (const m of mods) {
    const o = results[m.name][engine];
    if (!o) continue;
    const listed = KNOWN_UB[m.name]?.engines.includes(engine);
    if (listed && o.kind === 'undefined behaviour') console.log(`  ${m.name}  undefined behaviour (listed: ${KNOWN_UB[m.name].evidence.slice(0, 120)}): ${o.detail.slice(0, 100)}`);
    else if (listed) console.log(`  ${m.name}  STALE: listed as undefined behaviour on ${engine}, but ${o.kind}${o.detail ? `: ${o.detail.slice(0, 120)}` : ''}`);
    else if (o.kind !== 'pass' && o.kind !== 'compile error') console.log(`  ${m.name}  ${o.kind}: ${o.detail.slice(0, 160)}`);
  }
}
if (list || !engines.length) {
  console.log('\ncompile errors:');
  for (const m of mods) {
    const o = results[m.name].compile;
    if (o.kind !== 'pass' && (!list || o.detail.startsWith(list))) console.log(`  ${m.name}  ${o.detail.slice(0, 200)}`);
  }
}

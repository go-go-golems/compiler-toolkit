// suites.ts — what the gate runs, and what each must report (README.md, "Suites"). This file is the gate's
// definition: the counts here are the expectations (they replaced tools/uu/gates.expected), the minimum a key must pass.
// Raise a count when a change makes more pass; a lower count is a regression to explain in the commit that lowers it.
//
// Every suite is checked on the architectures it lists; `minutes` is its wall time on uu (the packing order) and
// `jobs` the cores it keeps busy.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { Arch, Expectation, Suite, Tier } from './types.ts';

const NODE = ['node', '--conditions=ctk-source', '--stack-size=4000'];
const ALL: Tier[] = ['affected', 'full'];
const at = (min: number): Expectation => ({ min });
const byArch = (min: Partial<Record<Arch, number>>): Expectation => ({ min });

// ------------------------------------------------------------------ npm test, per workspace

interface TestSpec {
  ws: string;
  expect: Record<string, Expectation>;
  arch?: Arch[];
  jobs?: number;
  minutes?: number;
}

/** each workspace's own `npm test` (its type-check, then its tests in the checks modes its script runs), with
 * reporter.ts counting pass, fail and skip per `node --test` run: records `checks-off` and `checks-on` */
const TESTS: TestSpec[] = [
  { ws: 'packages/toolkit', expect: { 'checks-off': at(36), 'checks-on': at(36) } },
  { ws: 'packages/mid', expect: { 'checks-off': at(9), 'checks-on': at(9) } },
  { ws: 'packages/rv32', expect: { 'checks-off': at(43) } },
  { ws: 'apps/c', expect: { 'checks-off': at(248), 'checks-on': at(248) }, jobs: 4, minutes: 3 },
  { ws: 'apps/query', expect: { 'checks-off': at(36), 'checks-on': at(4) } },
  { ws: 'apps/tensor', expect: { 'checks-on': at(31) }, minutes: 0.5 },
  { ws: 'apps/typed', expect: { 'checks-off': at(35) } },
  // AArch64 runs two more native tests than x86-64 does (the a64 backend's own, which need an AArch64 machine)
  { ws: 'apps/wasm', expect: { 'checks-off': byArch({ x64: 255, arm64: 257 }), 'checks-on': byArch({ x64: 255, arm64: 257 }) }, arch: ['x64', 'arm64'], jobs: 4, minutes: 1 },
  { ws: 'tools/bench', expect: { 'checks-off': at(4) } },
  { ws: 'tools/gate', expect: { 'checks-off': at(31) }, minutes: 0.5 }, // 32 in a git checkout; a gate's copy skips the one that reads git
];

const testSuites: Suite[] = TESTS.map(t => ({
  name: `test/${t.ws}`,
  what: `npm test in ${t.ws}`,
  cwd: t.ws,
  argv: ['npm', 'test'],
  report: 'node-test',
  arch: t.arch ?? ['x64'],
  jobs: t.jobs ?? 2,
  minutes: t.minutes ?? 0.3,
  timeout: 20,
  workspaces: [t.ws],
  expect: t.expect,
  tiers: ['quick', ...ALL],
}));

/** the quick tier's type-check of a workspace a change reaches (its tests run only when it changed itself) */
const typecheckSuites: Suite[] = TESTS.map(t => ({
  name: `typecheck/${t.ws}`,
  what: `npm run check in ${t.ws}`,
  cwd: t.ws,
  argv: ['npm', 'run', 'check'],
  report: 'exit',
  arch: ['x64'],
  jobs: 1,
  minutes: 0.2,
  timeout: 10,
  workspaces: [t.ws],
  expect: { ok: at(1) },
  tiers: ['quick'],
}));

// ------------------------------------------------------------------ the WebAssembly spec suites

const SPEC = { v1: at(18830), v2: at(52811) };

/** apps/wasm's spec runner on one engine: v1 (the 1.0 spec) and v2 (the 2.0 draft) */
function spec(engine: string, flags: string[], arch: Arch[], jobs = 1): Suite {
  return {
    name: `spec/${engine}`,
    what: `the WebAssembly spec suites v1 and v2 on ${engine}`,
    cwd: 'apps/wasm',
    argv: [...NODE, 'src/spec/main.ts', ...flags, '--work', '{work}', '--json', '{records}'],
    report: 'records',
    arch,
    jobs,
    minutes: 0.6,
    timeout: 20,
    workspaces: ['apps/wasm'],
    specData: true,
    expect: SPEC,
    tiers: ALL,
  };
}

const specSuites: Suite[] = [
  spec('interp', [], ['x64']),
  // --native is the machine's own backend: x86-64 on uu, AArch64 on bling
  spec('native', ['--native', '--jobs', '{jobs}'], ['x64', 'arm64'], 2),
  spec('native-checked', ['--native', '--checked', '--jobs', '{jobs}'], ['x64', 'arm64'], 2),
  spec('rv32', ['--rv32'], ['x64']),
  spec('rv32-emu', ['--rv32-emu'], ['x64']),
  // every module round-tripped through mid first (Wasm → mid → Wasm: apps/wasm's structurizer, CTK-015 phase 2)
  spec('rt-interp', ['--roundtrip'], ['x64']),
  spec('rt-native', ['--native', '--roundtrip', '--jobs', '{jobs}'], ['x64', 'arm64'], 2),
  spec('rt-rv32-emu', ['--rv32-emu', '--roundtrip'], ['x64']),
];

// ------------------------------------------------------------------ the C corpora

const CORPORA = {
  'c-testsuite': {
    script: 'corpus/c-testsuite.ts',
    dir: 'c-testsuite/tests/single-exec',
    // 00040 (an 8-queens search) times out on the interpreter; 00207 and 00219 are refused everywhere (CTK-015 phase 3
    // compiles 00213)
    expect: { interp: 217, native: 218, rv32emu: 218 },
    // on uu, 4 jobs each, three at once (CTK-017 scripts/01): 147 s (00040's 120 s timeout), 44 s, 80 s
    minutes: { interp: 2.5, native: 0.8, rv32emu: 1.4 },
    jobs: 2,
  },
  torture: {
    script: 'corpus/gcc-torture.ts',
    dir: 'gcc-torture/gcc/testsuite/gcc.c-torture/execute',
    // passes plus the tests of gcc-torture.ts's KNOWN_UB that raised UBError on that engine (the record's `passed`)
    expect: { interp: 1455, native: 1455, rv32emu: 1455 },
    // the KNOWN_UB entries per engine, every one of which must raise UBError there: a stale entry fails its record
    // `<engine>/known-ub` (7 on the interpreter, which checks the facts; none on the others)
    knownUB: { interp: 7, native: 0, rv32emu: 0 },
    // 345 s, 157 s and 378 s with 4 jobs each, the compile of the 1644 tests being 55 s of each
    minutes: { interp: 5.8, native: 2.6, rv32emu: 6.3 },
    jobs: 4,
  },
} as const;

/** a corpus on one engine (each engine a job of its own, so the three run at once; each compiles the corpus itself) */
const corpusSuites: Suite[] = Object.entries(CORPORA).flatMap(([corpus, c]) =>
  (['interp', 'native', 'rv32emu'] as const).map(
    (engine): Suite => ({
      name: `corpus/${corpus}/${engine}`,
      what: `${corpus} compiled by ctk-c, run on ${engine}`,
      prefix: `corpus/${corpus}`,
      cwd: 'apps/c',
      argv: [...NODE, c.script, '--engines', engine, '--jobs', '{jobs}', '--dir', `{thirdParty}/${c.dir}`, '--work', '{work}', '--out', '{work}/details.json', '--json', '{records}'],
      report: 'records',
      arch: ['x64'],
      jobs: c.jobs,
      minutes: c.minutes[engine],
      timeout: 30,
      workspaces: ['apps/c'],
      data: [c.dir],
      expect: { [engine]: at(c.expect[engine]), ...('knownUB' in c && c.knownUB[engine] ? { [`${engine}/known-ub`]: at(c.knownUB[engine]) } : {}) },
      failuresAllowed: 'a corpus has programs ctk-c refuses or that time out on an engine (apps/c/README.md lists them): the pass count is the gate',
      tiers: ALL,
    }),
  ),
);

// ------------------------------------------------------------------ the benchmarks' checksums

/** tools/bench check: every build of every kernel once, its checksum against clang's (13 kernels per build) */
const BENCH_BUILDS = ['clang', 'clang-novec', 'gcc', 'ours', 'ours-checked', 'ours-novec', 'ours+simd', 'ours-checked+simd', 'ctkc', 'ctkc-checked',
  // through mid first (CTK-015 phase 2): clang's modules round-tripped, ctk-c's program emitted as Wasm
  'ours-rt', 'ours-rt+simd', 'ctkc-rt'];
const benchSuite: Suite = {
  name: 'bench',
  what: "tools/bench check: every kernel build's checksum against clang's",
  cwd: '.',
  argv: [...NODE, 'tools/bench/bench.ts', 'check', '--work', '{work}', '--json', '{records}'],
  report: 'records',
  arch: ['x64', 'arm64'],
  jobs: 2,
  minutes: 1.6,
  timeout: 20,
  workspaces: ['tools/bench'],
  expect: Object.fromEntries(BENCH_BUILDS.map(b => [b, at(13)])),
  tiers: ALL,
};

// ------------------------------------------------------------------ the real-world ladder (coverage)

/** per project: the cores its runs keep busy (the harness runs at most 4 at once), its minutes on uu, and the counts it
 * must keep, per engine (`ref` is the reference build: lua and lua-T have none, clang's setjmp; two of Embench's fail to
 * build with it). Measured on uu with other agents' gates beside it (run gate-20261207-021449-bf23, b1ca179): the same
 * counts as CTK-011's last runs. A project without an entry runs with the defaults and no minimum. */
const REALWORLD: Record<string, { jobs?: number; minutes?: number; expect?: Record<string, number> }> = {
  cjson: { minutes: 3.2, expect: { interp: 22, native: 22, rv32emu: 22, ref: 22 } },
  // CoreMark (-fwrapv-pointer) and Embench (-fwrapv; huffbench also -fwrapv-pointer) compiled as their authors intend,
  // so the interpreter, which checks C's facts, runs them all (CTK-015 phase 3)
  coremark: { minutes: 1.3, expect: { interp: 5, native: 5, rv32emu: 5, ref: 5 } },
  embench: { minutes: 1.3, expect: { interp: 19, native: 19, rv32emu: 19, ref: 17 } },
  lua: { minutes: 34, expect: { interp: 33, native: 8, rv32emu: 33, ref: 5 } },
  quickjs: { minutes: 25, expect: { interp: 8, native: 8, rv32emu: 8, ref: 8 } },
  sqlite: { minutes: 31, expect: { interp: 3, native: 4, rv32emu: 4, ref: 5 } },
  zlib: { minutes: 5.7, expect: { interp: 6, native: 7, rv32emu: 6, ref: 7 } },
};

const REALWORLD_DIR = new URL('../../apps/c/realworld/', import.meta.url);

/** apps/c/realworld: pinned releases of real C projects built by ctk-c, run on three engines and the reference build;
 * one suite per project (apps/c/realworld/<name>/manifest.json), one record per engine. Opt-in (`--with realworld`):
 * about 400 core-minutes, 35 minutes on uu's 12 cores (Lua alone 34 on 4). Its failing runs are its known gaps; the
 * pass counts are the gate. */
const realworld = (roundtrip: boolean) => (name: string): Suite => {
  const m = JSON.parse(readFileSync(new URL(`${name}/manifest.json`, REALWORLD_DIR), 'utf8')) as { name: string; version: string };
  const r = REALWORLD[name] ?? {};
  const group = roundtrip ? 'realworld-rt' : 'realworld';
  return {
    name: `${group}/${name}`,
    what: `ctk-c on ${m.name} ${m.version}: its programs${roundtrip ? ' emitted as Wasm (mid → Wasm, the structurizer)' : ''} on interp, native, rv32emu and the reference build`,
    prefix: group,
    cwd: 'apps/c',
    argv: [...NODE, 'realworld/realworld.ts', 'all', name, '--jobs', '{jobs}', '--offline', ...(roundtrip ? ['--roundtrip'] : []), '--work', '{work}', '--json', '{records}'],
    report: 'records',
    arch: ['x64'],
    jobs: r.jobs ?? 4,
    minutes: r.minutes ?? 10,
    timeout: 150,
    workspaces: ['apps/c'],
    data: [`${m.name}-${m.version}`],
    expect: Object.fromEntries(Object.entries(r.expect ?? {}).map(([k, n]) => [`${name}/${k}`, at(n)])),
    failuresAllowed: "the ladder's failing runs are its known gaps (apps/c/realworld's report lists them by class): the pass counts are the gate",
    tiers: ['full'],
    optIn: true,
  };
};
const projects = readdirSync(REALWORLD_DIR)
  .filter(d => existsSync(new URL(`${d}/manifest.json`, REALWORLD_DIR)))
  .sort();
/** `realworld-rt/<project>` (`--with realworld-rt`): the same with ctk-c's programs emitted as Wasm and run from that
 * (realworld.ts --roundtrip, CTK-015 phase 2), the same counts */
const realworldSuites: Suite[] = [...projects.map(realworld(false)), ...projects.map(realworld(true))];

export const SUITES: Suite[] = [...testSuites, ...typecheckSuites, ...specSuites, ...corpusSuites, benchSuite, ...realworldSuites];

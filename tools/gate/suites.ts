// suites.ts — what the gate runs, and what each must report (README.md, "Suites"). This file is the gate's
// definition: the counts here are the expectations (they replaced tools/uu/gates.expected), the minimum a key must pass.
// Raise a count when a change makes more pass; a lower count is a regression to explain in the commit that lowers it.
//
// Every suite is checked on the architectures it lists; `minutes` is its wall time on uu (the packing order) and
// `jobs` the cores it keeps busy. A suite's `engine` decides whether it runs by default: native does, the interpreter
// and the RV32 emulator only when asked for (`--engines interp,rv32emu`; select.ts).
//
// What a suite reads is declared (inputs.ts, README.md "Declared inputs"): its workspaces, the parts of them it reads
// (`inputs.own`), other paths (`inputs.paths`), its data and its toolchains. Selection follows the declarations, and an
// enforced run (`--enforce`) checks them: a job that reads a file of the tree outside them fails, naming it.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { Arch, Expectation, InputDecl, Suite, Tier, Tool } from './types.ts';

const NODE = ['node', '--conditions=ctk-source', '--stack-size=4000'];
/** what a hosted C program needs under $CTK_THIRD_PARTY (apps/c/libc/fetch.ts's pinned names; `npm run libc:fetch -w
 * apps/c` makes them): wasi-libc, ctk-c's C library since CTK-018; compiler-rt, for the clang reference's builtins
 * (apps/c/libc/reference.ts); libc-test, for wasi-libc's own suite */
const WASI_LIBC = 'wasi-libc-wasi-sdk-34',
  COMPILER_RT = 'compiler-rt-18.1.8',
  LIBC_TEST = 'libc-test-18e28496';
const ALL: Tier[] = ['affected', 'full'];
/** the toolchains of a suite that compiles or links native code (a C compiler, the clang reference, gcc's builds, make) */
const NATIVE_TOOLS: Tool[] = ['node', 'cc', 'clang', 'gcc', 'make'];
/** what the gate's own definition reads beyond tools/gate, when it runs: the real-world manifests and patches (the
 * suites and the data's pins) and the two files that pin the other data (inputs.ts dataPins) */
const GATE_READS = ['apps/c/realworld/*/manifest.json', 'apps/c/realworld/*/**/*.patch', 'apps/c/libc/fetch.ts', 'apps/wasm/src/spec/data.ts'];
/** what the gate's end-to-end test runs: apps/typed's tests, on the toolkit (test/e2e.test.ts) */
const E2E = ['apps/typed/**', 'packages/toolkit/package.json', 'packages/toolkit/src/**'];
/** every workspace's package.json: the gate and gated read the workspace graph (select.ts readWorkspaces) */
const WORKSPACE_PACKAGES = ['apps/*/package.json', 'packages/*/package.json', 'tools/*/package.json'];
/** ctk-c as its runners read it: the compiler, its headers, its C library and native runtime */
const C_CORE = ['package.json', 'src/**', 'include/**', 'libc/**', 'native/**'];
const at = (min: number): Expectation => ({ min });
const byArch = (min: Partial<Record<Arch, number>>): Expectation => ({ min });

// ------------------------------------------------------------------ npm test, per workspace

interface TestSpec {
  ws: string;
  expect: Record<string, Expectation>;
  arch?: Arch[];
  jobs?: number;
  minutes?: number;
  data?: string[];
  /** beyond the workspace, what it depends on and the root files (inputs.ts) */
  inputs?: InputDecl;
  /** what its type-check reads beyond the workspace's sources, when that differs (tsc reads modules, not data) */
  typecheck?: InputDecl;
}

/** each workspace's own `npm test` (its type-check, then its tests in the checks modes its script runs), with
 * reporter.ts counting pass, fail and skip per `node --test` run: records `checks-off` and `checks-on`. npm itself
 * reads every workspace's package.json for the workspace list: every suite run through npm declares `npm` */
const TESTS: TestSpec[] = [
  { ws: 'packages/toolkit', expect: { 'checks-off': at(51), 'checks-on': at(51) } },
  // CTK-015 phase 4a: the optimizer's tests (opt.test.ts) are here; phase 4b added 10, CTK-018 one
  { ws: 'packages/mid', expect: { 'checks-off': at(55), 'checks-on': at(55) } },
  { ws: 'packages/rv32', expect: { 'checks-off': at(43) } },
  // CTK-021: the backends of mid, out of apps/wasm; their tests that need no Wasm front end came with them
  // (rv32-riscv.test.ts's 6, a64.test.ts's 4 immediate tests)
  { ws: 'packages/backend', expect: { 'checks-off': at(12), 'checks-on': at(12) }, inputs: { tools: NATIVE_TOOLS } },
  // CTK-015 phase 3 removed rules.test.ts (75 tests of the tree passes' rewrite rules) with the tree passes; their
  // successors on mid are tested in packages/mid
  // CTK-018: wasi-libc (tests of the archive, GNU C, the hosts with wasi-libc; the realworld test's reference); PR #16's
  // review (the compiler runs without node); CTK-019: Doom's SDL2 host (skipped without SDL2) and its V8 test; CTK-015 phase 4b: 2;
  // CTK-023: 3 (a function-like -D; manifest patches; a resumable decoder through the structurizer, natively)
  { ws: 'apps/c', expect: { 'checks-off': at(218), 'checks-on': at(218) }, jobs: 4, minutes: 3, data: [WASI_LIBC, COMPILER_RT], inputs: { tools: NATIVE_TOOLS } },
  { ws: 'apps/query', expect: { 'checks-off': at(36), 'checks-on': at(4) } },
  { ws: 'apps/tensor', expect: { 'checks-on': at(31) }, minutes: 0.5 },
  { ws: 'apps/typed', expect: { 'checks-off': at(35) } },
  // CTK-022: gb-riscv32 as apps/gb, in TypeScript since GBRV-013 (the compiler on a synthetic program, liveness, the
  // checked inputs, the image writer and C loader); its typecheck/ suite is tsc
  { ws: 'apps/gb', expect: { 'checks-off': at(13), 'checks-on': at(13) }, inputs: { tools: NATIVE_TOOLS } },
  // AArch64 runs two more native tests than x86-64 does (the a64 backend's own, which need an AArch64 machine);
  // CTK-015 phase 4b added 5 (layout.test.ts); CTK-021 moved 10 to packages/backend
  { ws: 'apps/wasm', expect: { 'checks-off': byArch({ x64: 250, arm64: 252 }), 'checks-on': byArch({ x64: 250, arm64: 252 }) }, arch: ['x64', 'arm64'], jobs: 4, minutes: 1, inputs: { tools: NATIVE_TOOLS } },
  // CTK-026: the compiler workbench's shell (projects, the diff, the page's blobs and policy, the worker protocol) and
  // ctk-c's workbench (tracing changes no output on any target, the browser's C library, the page's build); the page's
  // build reads SQLite's and Doom's sources from the third-party cache
  { ws: 'packages/workbench', expect: { 'checks-off': at(10), 'checks-on': at(10) } },
  { ws: 'apps/workbench', expect: { 'checks-off': at(16), 'checks-on': at(16) }, minutes: 6, data: [WASI_LIBC, 'sqlite-3.54.1', 'doom-e257a09-freedoom-0.13.0'], inputs: { tools: NATIVE_TOOLS } },
  { ws: 'tools/bench', expect: { 'checks-off': at(4) }, inputs: { tools: NATIVE_TOOLS } },
  // CTK-029 phase 6: 43 (refs.ts 3, roots.ts 4, enforce.ts 4, declared selection; the test that read git's ticket
  // readers is gone); 42 in an enforced run, which skips the enforced run inside it (strace does not nest); the
  // integration: 45, 44 enforced (a build's traces read without overflowing the stack; the harness is the job's import
  // closure). Its type-check follows gate.ts's import of gated's planner (`gate plan`) into tools/gated/src
  { ws: 'tools/gate', expect: { 'checks-off': at(44) }, minutes: 0.5, inputs: { paths: [...GATE_READS, ...WORKSPACE_PACKAGES, 'tools/gated/src/**', ...E2E] }, typecheck: { paths: ['tools/gated/package.json', 'tools/gated/src/**'] } },
  // CTK-029: gated, the scheduler (its core, the simulated cluster's scenarios on the catalogue generated from this
  // file, the real-process and socket tests) and its planner (the policy table events.ts on the pull requests of
  // 2026-12-07); phases 4-5 added the server's driver, host capacity, the timing cap and their scenarios; phase 6 the
  // audit, the expiry, keying by tree or inputs, and two scenarios; the integration the enforced remote test and a
  // cancelled request's report: 100 in a git checkout, 98 in a gate's copy (it skips the two that read git history),
  // 97 in an enforced run (the enforced remote test skips: strace does not nest)
  { ws: 'tools/gated', expect: { 'checks-off': at(97) }, minutes: 0.5, inputs: { paths: [...GATE_READS, ...WORKSPACE_PACKAGES] }, typecheck: {} },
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
  ...(t.data ? { data: t.data } : {}),
  inputs: { ...t.inputs, npm: true },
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
  // its sources and configuration, not its documents
  inputs: { ...(t.typecheck ?? t.inputs), own: ['**', '!**/*.md'], npm: true },
  expect: { ok: at(1) },
  tiers: ['quick'],
}));

/** the rule that makes ticket folders inert (refs.ts): no workspace's code names a path under ttmp/. It reads every
 * workspace's code, so a change to any selects it (a tenth of a minute) */
const ticketReferences: Suite = {
  name: 'check/ticket-references',
  what: "no workspace's code names a path under ttmp/ (so a change there selects nothing)",
  cwd: '.',
  argv: [...NODE, 'tools/gate/refs.ts'],
  report: 'exit',
  arch: ['x64'],
  jobs: 1,
  minutes: 0.1,
  timeout: 5,
  workspaces: TESTS.map(t => t.ws),
  inputs: { own: ['**', '!**/*.md'], paths: GATE_READS },
  expect: { ok: at(1) },
  tiers: ['quick', 'affected', 'full'],
};

// ------------------------------------------------------------------ the WebAssembly spec suites

const SPEC = { v1: at(18830), v2: at(52811) };

/** apps/wasm's spec runner, one way of running the modules (`name`) on one engine: v1 (the 1.0 spec) and v2 (the 2.0
 * draft) */
function spec(name: string, engine: string, flags: string[], arch: Arch[], jobs = 1): Suite {
  return {
    name: `spec/${name}`,
    what: `the WebAssembly spec suites v1 and v2 on ${name}`,
    engine,
    cwd: 'apps/wasm',
    argv: [...NODE, 'src/spec/main.ts', ...flags, '--work', '{work}'],
    list: [...NODE, 'src/spec/main.ts', ...flags, '--list-items'],
    report: 'records',
    arch,
    jobs,
    minutes: 0.6,
    timeout: 20,
    workspaces: ['apps/wasm'],
    // the runner and the compiler it drives (and the P4 board's host side, which the runner imports for --rv32-board),
    // not apps/wasm's tests, benchmarks or P4 firmware
    inputs: { own: ['package.json', 'src/**', 'p4/host/**'], tools: engine === 'native' ? ['node', 'cc'] : ['node'] },
    specData: true,
    expect: SPEC,
    tiers: ALL,
  };
}

const specSuites: Suite[] = [
  spec('interp', 'interp', [], ['x64']),
  // --native is the machine's own backend: x86-64 on uu, AArch64 on bling
  spec('native', 'native', ['--native', '--jobs', '{jobs}'], ['x64', 'arm64'], 2),
  spec('native-checked', 'native', ['--native', '--checked', '--jobs', '{jobs}'], ['x64', 'arm64'], 2),
  // through RV32's legalization, run by the interpreter
  spec('rv32', 'interp', ['--rv32'], ['x64']),
  spec('rv32-emu', 'rv32emu', ['--rv32-emu'], ['x64']),
  // every module round-tripped through mid first (Wasm → mid → Wasm: apps/wasm's structurizer, CTK-015 phase 2)
  spec('rt-interp', 'interp', ['--roundtrip'], ['x64']),
  spec('rt-native', 'native', ['--native', '--roundtrip', '--jobs', '{jobs}'], ['x64', 'arm64'], 2),
  spec('rt-rv32-emu', 'rv32emu', ['--rv32-emu', '--roundtrip'], ['x64']),
];

// ------------------------------------------------------------------ the C corpora

const CORPORA = {
  'c-testsuite': {
    script: 'corpus/c-testsuite.ts',
    dir: 'c-testsuite/tests/single-exec',
    // 00040 (an 8-queens search) times out on the interpreter; 00219 is refused everywhere (CTK-015 phase 3 compiles
    // 00213, CTK-018 00207, a VLA: native's count is CTK-018's, the slow engines' are from before it)
    expect: { interp: 217, native: 219, rv32emu: 218 },
    // on uu, 4 jobs each, three at once (CTK-017 scripts/01): 147 s (00040's 120 s timeout), 44 s, 80 s
    minutes: { interp: 2.5, native: 0.8, rv32emu: 1.4 },
    jobs: 2,
  },
  torture: {
    script: 'corpus/gcc-torture.ts',
    dir: 'gcc-torture/gcc/testsuite/gcc.c-torture/execute',
    // passes plus the tests of gcc-torture.ts's KNOWN_UB that raised UBError on that engine (the record's `passed`)
    // native: CTK-018's (VLAs, _Complex and the empty asm compile; three tests lost tmpnam with wasi-libc); the slow
    // engines' counts are from before it
    expect: { interp: 1455, native: 1518, rv32emu: 1455 },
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
      engine,
      prefix: `corpus/${corpus}`,
      cwd: 'apps/c',
      argv: [...NODE, c.script, '--engines', engine, '--jobs', '{jobs}', '--dir', `{thirdParty}/${c.dir}`, '--work', '{work}', '--out', '{work}/details.json'],
      list: [...NODE, c.script, '--engines', engine, '--dir', `{thirdParty}/${c.dir}`, '--list-items'],
      report: 'records',
      arch: ['x64'],
      jobs: c.jobs,
      minutes: c.minutes[engine],
      timeout: 30,
      workspaces: ['apps/c'],
      inputs: { own: [...C_CORE, 'corpus/**'], tools: engine === 'native' ? ['node', 'cc'] : ['node'] },
      data: [c.dir, WASI_LIBC],
      expect: { [engine]: at(c.expect[engine]), ...('knownUB' in c && c.knownUB[engine] ? { [`${engine}/known-ub`]: at(c.knownUB[engine]) } : {}) },
      failuresAllowed: 'a corpus has programs ctk-c refuses or that time out on an engine (apps/c/docs/testing.md lists them): the pass count is the gate',
      ...(corpus === 'torture' ? { memoryHeavy: '1,644 programs compiled and run four at a time' } : {}),
      tiers: ALL,
    }),
  ),
);

// ------------------------------------------------------------------ wasi-libc's own tests (CTK-018)

/** wasi-libc's wasm32-wasip1 test list (its CI's: libc-test's functional tests and wasi-libc's own, apps/c/libc/tests.json)
 * compiled by ctk-c with wasi-libc and run natively: every one passes, as with clang in wasi-libc's CI */
const libcTestSuite: Suite = {
  name: 'libc-test/native',
  what: "wasi-libc's own test suite compiled by ctk-c, run natively",
  engine: 'native',
  prefix: 'libc-test',
  cwd: 'apps/c',
  argv: [...NODE, 'libc/test.ts', '--engines', 'native'],
  list: [...NODE, 'libc/test.ts', '--engines', 'native', '--list-items'],
  report: 'records',
  arch: ['x64'],
  jobs: 1,
  minutes: 2,
  timeout: 15,
  workspaces: ['apps/c'],
  inputs: { own: C_CORE, tools: ['node', 'cc'] },
  data: [WASI_LIBC, LIBC_TEST],
  expect: { native: at(120) },
  tiers: ALL,
};

// ------------------------------------------------------------------ the benchmarks' checksums

/** tools/bench check: every build of every kernel once, its checksum against clang's (13 kernels per build) */
const BENCH_BUILDS = ['clang', 'clang-novec', 'gcc', 'ours', 'ours-checked', 'ours-novec', 'ours+simd', 'ours-checked+simd', 'ctkc', 'ctkc-checked',
  // through mid first (CTK-015 phase 2): clang's modules round-tripped, ctk-c's program emitted as Wasm
  'ours-rt', 'ours-rt+simd', 'ctkc-rt'];
const benchSuite: Suite = {
  name: 'bench',
  what: "tools/bench check: every kernel build's checksum against clang's",
  cwd: '.',
  argv: [...NODE, 'tools/bench/bench.ts', 'check', '--work', '{work}'],
  list: [...NODE, 'tools/bench/bench.ts', 'check', '--list-items'],
  report: 'records',
  arch: ['x64', 'arm64'],
  jobs: 2,
  minutes: 1.6,
  timeout: 20,
  workspaces: ['tools/bench'],
  inputs: { tools: NATIVE_TOOLS },
  expect: Object.fromEntries(BENCH_BUILDS.map(b => [b, at(13)])),
  tiers: ALL,
};

// ------------------------------------------------------------------ the real-world ladder (coverage)

/** per project: its minutes on uu per engine (the harness runs at most 4 of a project's runs at once; native: the
 * build and the runs; interp and rv32emu: their runs' total; both from CTK-015 phase 3's last ladder on uu,
 * 2026-12-07), and the counts it must keep, per engine (`ref` is the reference build, which runs with the native suite:
 * lua and lua-T have none, clang's setjmp). The counts are CTK-011's last runs'.
 * A project without an entry runs with the defaults and no minimum. */
const REALWORLD: Record<string, { minutes?: Record<string, number>; expect?: Record<string, number>; timeout?: number }> = {
  cjson: { minutes: { native: 0.4, interp: 1, rv32emu: 1 }, expect: { interp: 22, native: 22, rv32emu: 22, ref: 22 } },
  // CoreMark (-fwrapv-pointer) and Embench (-fwrapv; huffbench also -fwrapv-pointer) compiled as their authors intend,
  // so the interpreter, which checks C's facts, runs them all (CTK-015 phase 3)
  coremark: { minutes: { native: 0.2, interp: 0.2, rv32emu: 0.3 }, expect: { interp: 5, native: 5, rv32emu: 5, ref: 5 } },
  // ref 19 since CTK-018: the reference links compiler-rt's builtins, so aha-mont64 and cubic (__multi3) build
  // CTK-019: the eight Freedoom timedemos, each judged by gcc's frame digest; the reference runs one more (the 300-frame
  // run for the slow engines, which ours runs only on interp and rv32emu); since CTK-018 on wasi-libc
  doom: { minutes: { native: 1 }, expect: { native: 8, ref: 9 } },
  embench: { minutes: { native: 0.2, interp: 0.6, rv32emu: 0.5 }, expect: { interp: 19, native: 19, rv32emu: 19, ref: 19 } },
  lua: { minutes: { native: 0.6, interp: 28, rv32emu: 11 }, expect: { interp: 33, native: 8, rv32emu: 33, ref: 5 } },
  // CTK-024: the release's .exp tests the gcc build passes (197, and hello) as built, and (190, and hello) with a
  // collection before every allocation (micropython-gcstress, -fgc-roots' stress test); 2 of each fail (wasi-libc's
  // working directory). micropython-nothrow's 2 runs are the only ones the reference build runs (clang's setjmp)
  micropython: { minutes: { native: 8 }, expect: { native: 387, ref: 2 } },
  quickjs: { minutes: { native: 0.4, interp: 15, rv32emu: 20 }, expect: { interp: 8, native: 8, rv32emu: 8, ref: 8 } },
  sqlite: { minutes: { native: 1, interp: 6, rv32emu: 7 }, expect: { interp: 3, native: 4, rv32emu: 4, ref: 5 } },
  zlib: { minutes: { native: 0.4, interp: 1.2, rv32emu: 0.6 }, expect: { interp: 6, native: 7, rv32emu: 6, ref: 7 } },
  // CTK-023 (native only so far): zstd's round trips, CLI and tests; xz's round trips, test files and 16 tuktest
  // programs, whose reference fails (tuktest's setjmp: clang's exception-handling tag section, as Lua's); chibicc's
  // assembler text for its tests, its sources, -E and a workload
  chibicc: { minutes: { native: 1 }, expect: { native: 52, ref: 52 } },
  // xz's round-trip suite compiles liblzma 19 times through the structurizer (lzma_decode alone about 40 s natively):
  // 14 min on a busy uu (gate affected, 5f9895c), over 20 under a full gate beside Csmith; hence its own timeout
  xz: { minutes: { native: 12 }, expect: { native: 20, ref: 4 }, timeout: 45 },
  zstd: { minutes: { native: 7 }, expect: { native: 14, ref: 14 } },
};

const REALWORLD_DIR = new URL('../../apps/c/realworld/', import.meta.url);

/** projects whose builds use much memory (CTK-029 design §6.4: not beside a timed run): each program is compiled whole */
const MEMORY_HEAVY: Record<string, string> = {
  xz: 'liblzma compiled whole into each of 19 programs',
  micropython: 'the MicroPython interpreter compiled whole, several programs at once',
};

/** apps/c/realworld: pinned releases of real C projects built by ctk-c; one suite per project and engine
 * (`realworld/<project>/<engine>`, from apps/c/realworld/<name>/manifest.json). The native suite also runs the reference
 * build; the interpreter's and the emulator's run only when asked for (select.ts), being the ladder's slow part (35
 * minutes on uu, against about 3 for the native suites). Its failing runs are its known gaps; the pass counts are the
 * gate. */
const realworld = (roundtrip: boolean) => (name: string): Suite[] => {
  const m = JSON.parse(readFileSync(new URL(`${name}/manifest.json`, REALWORLD_DIR), 'utf8')) as { name: string; version: string; patches?: string[] };
  // the extraction's name, as apps/c/realworld/manifest.ts's loadProject makes it: with patches, their hash in it
  let extraction = `${m.name}-${m.version}`;
  if (m.patches?.length) {
    const h = createHash('sha256');
    for (const x of m.patches) h.update(readFileSync(new URL(`${name}/${x.slice(5)}`, REALWORLD_DIR))).update('\0');
    extraction += `-patched-${h.digest('hex').slice(0, 12)}`;
  }
  const r = REALWORLD[name] ?? {};
  const group = roundtrip ? 'realworld-rt' : 'realworld';
  return (['native', 'interp', 'rv32emu'] as const).map(engine => {
    const keys = engine === 'native' ? ['native', 'ref'] : [engine];
    return {
      name: `${group}/${name}/${engine}`,
      what: `ctk-c on ${m.name} ${m.version}: its programs${roundtrip ? ' emitted as Wasm (mid → Wasm, the structurizer)' : ''} on ${engine}${engine === 'native' ? ', and the reference build' : ''}`,
      engine,
      prefix: group,
      cwd: 'apps/c',
      argv: [...NODE, 'realworld/realworld.ts', 'all', name, '--engines', engine, ...(engine === 'native' ? [] : ['--no-reference']), '--jobs', '{jobs}', '--offline', ...(roundtrip ? ['--roundtrip'] : []), '--work', '{work}'],
      list: [...NODE, 'realworld/realworld.ts', 'all', name, '--engines', engine, ...(engine === 'native' ? [] : ['--no-reference']), '--list-items'],
      report: 'records',
      arch: ['x64'],
      jobs: engine === 'native' ? 2 : 4,
      minutes: r.minutes?.[engine] ?? (engine === 'native' ? 1 : 10),
      timeout: r.timeout ?? (engine === 'native' ? 20 : 150),
      workspaces: ['apps/c'],
      // ctk-c, the harness, this project's directory and the projects' shared sources (realworld/wasi, `ours:../wasi/…`):
      // not the other projects'
      inputs: { own: [...C_CORE, 'realworld/*.ts', 'realworld/wasi/**', `realworld/${name}/**`], tools: engine === 'native' ? ['node', 'cc', 'clang'] : ['node'] },
      data: [extraction, WASI_LIBC, ...(engine === 'native' ? [COMPILER_RT] : [])],
      expect: Object.fromEntries(Object.entries(r.expect ?? {}).filter(([k]) => keys.includes(k)).map(([k, n]) => [`${name}/${k}`, at(n)])),
      failuresAllowed: "the ladder's failing runs are its known gaps (apps/c/realworld's report lists them by class): the pass counts are the gate",
      ...(MEMORY_HEAVY[name] ? { memoryHeavy: MEMORY_HEAVY[name] } : {}),
      tiers: ALL,
    };
  });
};
const projects = readdirSync(REALWORLD_DIR)
  .filter(d => existsSync(new URL(`${d}/manifest.json`, REALWORLD_DIR)))
  .sort();
/** `realworld-rt/<project>/<engine>`: the same with ctk-c's programs emitted as Wasm and run from that (realworld.ts
 * --roundtrip, CTK-015 phase 2), the same counts */
const realworldSuites: Suite[] = [...projects.flatMap(realworld(false)), ...projects.flatMap(realworld(true))];

// ------------------------------------------------------------------ apps/gb (CTK-022)

/** apps/gb's checks beyond npm test: the interpreter against the SM83 specification, the P4's PIE renderer (its SIMD
 * operations emulated) against the reference renderer, and each game's code image placed by the C loader at three bases
 * against direct encoding. The last needs the commercial ROMs, which are never in git: `gb-roms` under
 * $CTK_THIRD_PARTY (apps/gb/tools/roms.ts). Its golden tables (`npm run golden`) are a diagnostic, not a gate. */
const gb = (name: string, what: string, argv: string[], minutes: number, data?: string[]): Suite => ({
  name: `gb/${name}`,
  what,
  cwd: 'apps/gb',
  argv,
  report: 'exit',
  arch: ['x64'],
  jobs: 1,
  minutes,
  timeout: 15,
  workspaces: ['apps/gb'],
  inputs: { own: ['**', '!**/*.md', '!docs/**'], tools: ['node', 'cc', 'make'], ...(argv[0] === 'npm' ? { npm: true } : {}) },
  ...(data ? { data } : {}),
  expect: { ok: at(1) },
  tiers: ALL,
});
const gbSuites: Suite[] = [
  gb('cpu-test', 'apps/gb: make cpu-test, the interpreter against the SM83 specification (1,462,272 vectors)', ['make', 'cpu-test'], 0.2),
  gb('pie-test', "apps/gb: make pie-test, the P4's PIE renderer emulated against the reference renderer", ['make', 'pie-test'], 0.1),
  gb('image-check', "apps/gb: each game's code image placed by the C loader at three bases equals direct encoding (the ROMs)", ['npm', 'run', 'image-check', '--', '--require-roms'], 1.7, ['gb-roms']),
];

export const SUITES: Suite[] = [...testSuites, ...typecheckSuites, ticketReferences, ...specSuites, ...corpusSuites, libcTestSuite, benchSuite, ...realworldSuites, ...gbSuites];

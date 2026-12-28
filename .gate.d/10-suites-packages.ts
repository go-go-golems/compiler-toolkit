// 10-suites-packages.ts — each workspace's own tests and type-check, and the rule that keeps ticket folders inert.
//
// A suite is data: a command (an argv array and a directory), how it reports, the architectures it is checked on, the
// cores it keeps busy and its expected minutes, its timeout, the workspaces whose code it runs, the data it reads, and
// its expectations: per record key, the minimum that must pass (by architecture where they differ). Raise a count when
// a change makes more pass; a lower count is a regression to explain in the commit that lowers it. What a suite reads
// is declared (tools/gate's README, "Declared inputs"): its workspaces, the parts of them it reads (`inputs.own`), other
// paths (`inputs.paths`), its data and its toolchains; selection follows the declarations, and every job of gated runs
// enforced: a job that reads a file of the tree outside them fails, naming it.

import type { Arch, Expectation, GateConfig, InputDecl } from '@go-go-golems/ctk-gate';
import { ALL, at, byArch, COMPILER_RT, GATE_READS, NATIVE_TOOLS, NODE, TEST_RUNNER, WASI_LIBC, WORKSPACE_PACKAGES } from '#gate/lib.ts';

interface TestSpec {
  ws: string;
  expect: Record<string, Expectation>;
  arch?: Arch[];
  jobs?: number;
  minutes?: number;
  /** its timeout in minutes (default 20) */
  timeout?: number;
  data?: string[];
  /** data its jobs fetch first (02-data.ts, g.fetch) */
  fetch?: string[];
  /** beyond the workspace, what it depends on and the root files (inputs.ts) */
  inputs?: InputDecl;
  /** what its type-check reads beyond the workspace's sources, when that differs (tsc reads modules, not data) */
  typecheck?: InputDecl;
}

/** each workspace's tests as its `npm test` runs them, one item per test file and checks mode (CTK-JS-010): the runner
 * (tools/gate/node-tests.ts) reads the files, node's flags and the modes from the workspace's test script, and
 * reporter.ts counts pass, fail and skip per file: records `checks-off` and `checks-on`, each the sum over its mode's
 * files. The modes of `expect` are the script's (test/config.test.ts checks it). The script's type-check
 * (`npm run check`) is the workspace's typecheck/ suite */
const TESTS: TestSpec[] = [
  { ws: 'packages/toolkit', expect: { 'checks-off': at(51), 'checks-on': at(51) } },
  { ws: 'packages/run', expect: { 'checks-off': at(5), 'checks-on': at(5) }, arch: ['x64', 'arm64'], inputs: { tools: NATIVE_TOOLS } },
  // CTK-015 phase 4a: the optimizer's tests (opt.test.ts) are here; phase 4b added 10, CTK-018 one
  { ws: 'packages/mid', expect: { 'checks-off': at(116), 'checks-on': at(116) } },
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
  { ws: 'apps/hm', expect: { 'checks-off': at(33), 'checks-on': at(33) }, arch: ['x64', 'arm64'] },
  // CTK-DATALOG-002: the default strategy and updates (3), a database in linear memory (9)
  // CTK-DATALOG-003: negated goals (8), best values (18), both in random programs (4), dead rows (1), questions (3); the
  // random ones also against the logic textbook's evaluator
  // CTK-DATALOG-004: taking rows out by height (8)
  { ws: 'apps/datalog', expect: { 'checks-off': at(107), 'checks-on': at(107) }, arch: ['x64', 'arm64'], minutes: 2 },
  // all answers and errors against the logic textbook's systems, on Mid, as Wasm and natively; CTK-PROLOG-002: garbage collection, catch/3 and findall/3 (18);
  // CTK-PROLOG-003: built-in predicates and output (17), clauses that change (13); CTK-PROLOG-005: goals that wait for a value (17).
  // A compiled program answers many questions: 9 minutes of a laptop's
  // CPU for both modes with a process for each file (5 minutes with two at a time), 8 with one for all (`npm test`). Five tests that
  // TK_CHECKS cannot change run once
  // CTK-PROLOG-004: the rest of a goal as a term (4), tables of answers (12)
  { ws: 'apps/prolog', expect: { 'checks-off': at(167), 'checks-on': at(159) }, arch: ['x64', 'arm64'], minutes: 5, inputs: { tools: NATIVE_TOOLS } },
  { ws: 'apps/match', expect: { 'checks-off': at(15), 'checks-on': at(15) }, arch: ['x64', 'arm64'] },
  { ws: 'apps/automata', expect: { 'checks-off': at(9), 'checks-on': at(9) }, arch: ['x64', 'arm64'] },
  { ws: 'apps/shader', expect: { 'checks-off': at(10), 'checks-on': at(10) }, arch: ['x64', 'arm64'] },
  // CTK-CIRCUIT-001: every target against a reference simulator, and the interpreter, the JavaScript text, Wasm and SIMD
  // lanes against each other bit for bit; the shaders need a browser (npm run test:gpu) and are not a suite
  { ws: 'apps/circuit', expect: { 'checks-off': at(134), 'checks-on': at(134) }, arch: ['x64', 'arm64'] },
  { ws: 'apps/query', expect: { 'checks-off': at(36), 'checks-on': at(4) } },
  // CTK-ASK-001: half of its time are random queries at every stage, and in the engine with pauses and saves
  { ws: 'apps/ask', expect: { 'checks-off': at(31), 'checks-on': at(31) }, arch: ['x64', 'arm64'], minutes: 2 },
  { ws: 'apps/minikanren', expect: { 'checks-off': at(50), 'checks-on': at(50) }, arch: ['x64', 'arm64'] },
  { ws: 'apps/egraph', expect: { 'checks-off': at(16), 'checks-on': at(16) }, arch: ['x64', 'arm64'] },
  { ws: 'apps/common-lisp', expect: { 'checks-off': at(62), 'checks-on': at(62) }, arch: ['x64', 'arm64'], inputs: { tools: NATIVE_TOOLS } },
  { ws: 'apps/scheme', expect: { 'checks-off': at(100), 'checks-on': at(100) }, arch: ['x64', 'arm64'], inputs: { tools: NATIVE_TOOLS } },
  { ws: 'apps/jvm', expect: { 'checks-off': at(5), 'checks-on': at(5) } },
  { ws: 'packages/jvm', expect: { 'checks-off': at(7), 'checks-on': at(7) } },
  // meanings of ops (mid's words) and the checks of rules, lowerings and passes; its guides' examples are tests too, and
  // those of mid's guides to computed goto. CTK-GOTO-001: its interpreters on four engines, native code among them
  { ws: 'packages/meaning', expect: { 'checks-off': at(70), 'checks-on': at(70) }, minutes: 0.5, inputs: { paths: ['packages/mid/docs/**'], tools: NATIVE_TOOLS }, typecheck: {} },
  { ws: 'apps/scx', expect: { 'checks-off': at(4), 'checks-on': at(4) }, inputs: { tools: ['node', 'cc'] } },
  { ws: 'apps/elixir', expect: { 'checks-off': at(26), 'checks-on': at(26) }, arch: ['x64', 'arm64'], inputs: { tools: NATIVE_TOOLS } },
  { ws: 'apps/evm', expect: { 'checks-off': at(27), 'checks-on': at(27) }, arch: ['x64', 'arm64'] },
  { ws: 'apps/halide', expect: { 'checks-off': at(16), 'checks-on': at(16) }, arch: ['x64', 'arm64'], inputs: { tools: NATIVE_TOOLS } },
  { ws: 'apps/tensor', expect: { 'checks-on': at(31) }, minutes: 0.5 },
  // CTK-INFER-001: a small network as a graph, rewrites for whole numbers, a memory plan, and generated matrix kernels
  // against plain loops. The compiler of its textbook has checks of its own (apps/infer/textbook, npm test), not a suite
  { ws: 'apps/infer', expect: { 'checks-on': at(11) } },
  { ws: 'apps/typed', expect: { 'checks-off': at(35) } },
  // CTK-022: gb-riscv32 as apps/gb, in TypeScript since GBRV-013 (the compiler on a synthetic program, liveness, the
  // checked inputs, the image writer and C loader); its typecheck/ suite is tsc
  { ws: 'apps/gb', expect: { 'checks-off': at(13), 'checks-on': at(13) }, inputs: { tools: NATIVE_TOOLS } },
  // AArch64 runs two more native tests than x86-64 does (the a64 backend's own, which need an AArch64 machine);
  // CTK-015 phase 4b added 5 (layout.test.ts); CTK-021 moved 10 to packages/backend
  { ws: 'apps/wasm', expect: { 'checks-off': byArch({ x64: 250, arm64: 252 }), 'checks-on': byArch({ x64: 250, arm64: 252 }) }, arch: ['x64', 'arm64'], jobs: 4, minutes: 1, inputs: { tools: NATIVE_TOOLS } },
  // CTK-038: apps/js, a JavaScript engine in V8's shape (milestone 1): the importer of node 22's bytecode, ign and its
  // interpreter on the corpus, tjs and its check elimination, the lowering to mid, Wasm and native code, the rtq Number
  // builtins against the host on the interpreter, Wasm and native code, the rtq compiler and runtime/number.rtq against
  // the library (the native tests run on both architectures), the cold layout of rtq's deferred, and x86-64's
  // overflow branches. CTK-JS-002: the generic builtins (runtime/generic.rtq) against the host on the three engines, the
  // speculate-nothing policy's generic versions against the interpreter on mid, Wasm and native code, and the
  // numbers-only programs run with their functions compiled, on Wasm and natively. Its capturing tests need node 22's
  // V8: the job fetches node v22.23.5 (CTK-JS-001, which also added literals and constants from the source, exceptions,
  // and the corpus's boilerplates.js and exceptions.js). CTK-JS-003: rtq's classes, the string core and the number
  // conversions against the host, and whole programs (19 corpus programs compiled with the runtime and the image, run
  // as WASI commands on mid's interpreter, Wasm and native code). CPU-bound differential tests, each file twice (checks
  // off, on), each a runner process of its own since CTK-JS-010: at least 4 at once, more while the host is free. CTK-JS-006: the regular-expression engine against node 22's
  // RegExp (4 tests; mid's is skipped with checks on) and the case table against its toUpperCase/toLowerCase (2).
  // CTK-JS-005: the precise collector on random graphs, broken heaps and a too-small to-space, on mid's interpreter and
  // Wasm (gc.test.ts, 9 tests; its programs under stress are stress/js-gc's)
  // CTK-JS-004: 340 tests (the object model, the inspector, the library, Math); 1061 s and 4 GB on bling before the
  // whole programs ran on WebAssembly alone under TK_CHECKS (j2630, 2026-12-09); with the collector, the regex engine
  // and two more corpus programs (regexps.js, indexed.js) 365 tests, one of them skipped with checks on: 1050 s and 7.1
  // GB on uu (j2955), 1189 s on bling (j2943), and a first job on uu stopped at the 20-minute timeout (j2942; checkpoint
  // r2930, 2026-12-09). Timeout 40: 365 tests, both modes in one job, measured about 19 minutes at 4 workers.
  // CTK-JS-013: 12 more (numbers-builtins, numbers-types, numbers-code, and numbers.js whole); 381/380 in r3188, and
  // CTK-JS-TRACE-REPL's stages.test.ts (7). CTK-JS-011: the library (Symbol, iteration, Map and Set, JSON, the URI
  // functions, the string methods with regular expressions): 11 corpus programs whole (6 new, 5 that needed it),
  // library-builtins.test.ts (2), the per-program tests of the six new programs; the long files split for the per-file
  // runner (whole, interp, generic, the coverage count): 432/431 measured in r3286 (j3291, j3292); then whole-mid-k,
  // whole-wasm-k, whole-native-k, a test per program and engine: 46 programs x 3 engines checks off (92 more), Wasm
  // alone checks on (no change; the 13 mid and native files have one skipped test each, since node counts a file
  // without tests as one passed); 524/431 in r3349. Merged with CTK-JS-014 (#57): its profile, guards, prune and
  // guarded-* files (56 per mode in its j3330), prune.test.ts's symbol-key test (1), and profiles.js in the corpus
  // (interp-ign, interp-wasm and import.test.ts one each per mode, whole on three engines checks off and Wasm on)
  { ws: 'apps/js', expect: { 'checks-off': at(588), 'checks-on': at(493) }, arch: ['x64', 'arm64'], jobs: 4, minutes: 19, timeout: 40, fetch: ['node-22.23.5'], inputs: { tools: NATIVE_TOOLS } },
  // CTK-026: the compiler workbench's shell (projects, the diff, the page's blobs and policy, the worker protocol) and
  // ctk-c's workbench (tracing changes no output on any target, the browser's C library, the page's build); the page's
  // build reads SQLite's and Doom's sources from the third-party cache
  // CTK-JS-020: apps/qjs, QuickJS on ctk-c (the bytecode decoder against QuickJS's own stack sizes, the CLI's three
  // pipelines); its tests build QuickJS (about a minute, cached in the job's work) from 47-qjs.ts's qjs-quickjs; checks
  // off only (its npm test runs them once: they compile QuickJS, and the toolkit's own suites cover TK_CHECKS)
  { ws: 'apps/qjs', expect: { 'checks-off': at(7) }, minutes: 3, data: [WASI_LIBC], fetch: ['qjs-quickjs'], inputs: { tools: NATIVE_TOOLS }, typecheck: { tools: NATIVE_TOOLS } },
  // CTK-SQLITE-001: apps/sqlite, programs for SQLite's virtual machine: the IR in JavaScript (7), and inside the SQLite
  // that its tests build with ctk-c (14; half a minute, cached in the job's copy of the tree) from 48-sqlite.ts's sqlite-vdbe
  // CTK-DATALOG-003: rules of apps/datalog that it refuses (1)
  { ws: 'apps/sqlite', expect: { 'checks-off': at(22), 'checks-on': at(22) }, minutes: 3, data: [WASI_LIBC], fetch: ['sqlite-vdbe'], inputs: { tools: NATIVE_TOOLS } },
  // CTK-WB-002: shared IR listing and origin rendering, two JS capture and import cases and the 20 guided programs.
  { ws: 'packages/workbench', expect: { 'checks-off': at(15), 'checks-on': at(15) } },
  { ws: 'apps/workbench', expect: { 'checks-off': at(42), 'checks-on': at(42) }, minutes: 6, data: [WASI_LIBC, 'sqlite-3.54.1', 'doom-e257a09-freedoom-0.13.0'], inputs: { tools: NATIVE_TOOLS } },
  { ws: 'packages/continuations', expect: { 'checks-off': at(4), 'checks-on': at(4) } },
  // CTK-OS-002: compiled programs stopped, moved between native code and WebAssembly at every request and compared at
  // each stop. Check both architectures. The two-host ticket experiment also moves the actual image.
  { ws: 'os/courier', expect: { 'checks-off': at(107), 'checks-on': at(107) }, arch: ['x64', 'arm64'], inputs: { tools: NATIVE_TOOLS } },
  { ws: 'os/glass', expect: { 'checks-off': at(9), 'checks-on': at(9) }, arch: ['x64', 'arm64'],
    inputs: { paths: ['os/courier/examples/**'] } },
  { ws: 'os/keys', expect: { 'checks-off': at(3), 'checks-on': at(3) }, arch: ['x64', 'arm64'],
    inputs: { paths: ['os/courier/examples/**'] } },
  { ws: 'os/continuum', expect: { 'checks-off': at(2), 'checks-on': at(2) }, arch: ['x64', 'arm64'],
    inputs: { paths: ['os/courier/examples/**'] } },
  { ws: 'os/garden', expect: { 'checks-off': at(3), 'checks-on': at(3) }, arch: ['x64', 'arm64'] },
  { ws: 'os/postbox', expect: { 'checks-off': at(6), 'checks-on': at(6) }, arch: ['x64', 'arm64'] },
  { ws: 'tools/bench', expect: { 'checks-off': at(4) }, inputs: { tools: NATIVE_TOOLS } },
  // CTK-JS-008: the JS benchmarks' options and reports, and the JS kernel fib on every build (node 22.23.5's)
  { ws: 'tools/bench-js', expect: { 'checks-off': at(5) }, fetch: ['node-22.23.5'], inputs: { tools: NATIVE_TOOLS } },
  // tools/gate: the gate and gated, the scheduler (one workspace since CTK-029 phase 7): the gate's units (refs.ts,
  // roots.ts, enforce.ts, declared selection), the configuration and its loader, the scheduler's core, the simulated
  // cluster's scenarios on the catalogue, the real-process and socket tests, a toy repository end to end, and the
  // planner on the pull requests of 2026-12-07 with this repository's .gate.d/. Before the merge: tools/gate 44 and
  // tools/gated 97 in an enforced run. Phase 7: 140 tests, 137 in a gated job (three skip there:
  // remote.test.ts's enforced test, since strace does not nest, and plan.test.ts's two that need the git history the
  // uploaded tree has not; r129). CTK-JS-010: 265 in a gated job, per file (r2994; 270 by hand, of which 5 skip there)
  // test/timing.test.ts runs the repository's timed commands, tools/bench/timing.sh, with a stub node (CTK-043)
  { ws: 'tools/gate', expect: { 'checks-off': at(265) }, minutes: 1, inputs: { paths: ['.gate.d/**', 'tools/bench/timing.sh', ...GATE_READS, ...WORKSPACE_PACKAGES] }, typecheck: {} },
];

export default (g: GateConfig) => {
  // each workspace's tests, per test file and checks mode, elastic while running (CTK-041's batches, CTK-JS-010): one
  // runner process per file, as many at once as the job's grant, which grows while nobody waits and gives workers back
  // when work waits. Its least is `jobs`; `upTo` is every core of the largest host (uu's 16): the scheduler grants at
  // most the cores the host may use now and the job's files, and a job runs at most as many files at once as the CPUs
  // it was given (bling pins a job to its cores). One file per process: a process costs about 0.15 s, a file seconds
  // to minutes
  for (const t of TESTS)
    g.suite({
      name: `test/${t.ws}`,
      what: `the tests of ${t.ws}, as its npm test runs them, per file and checks mode`,
      cwd: t.ws,
      argv: ['node', '../../tools/gate/node-tests.ts', '--jobs', '{jobs}'],
      list: ['node', '../../tools/gate/node-tests.ts', '--list-items'],
      report: 'records',
      arch: t.arch ?? ['x64'],
      jobs: t.jobs ?? 2,
      upTo: 16,
      batch: 1,
      minutes: t.minutes ?? 0.3,
      timeout: t.timeout ?? 20,
      workspaces: [t.ws],
      ...(t.data ? { data: t.data } : {}),
      ...(t.fetch ? { fetch: t.fetch } : {}),
      // the runner and the reporter it loads run from the job's copy of the tree
      inputs: { ...t.inputs, paths: [...(t.inputs?.paths ?? []), ...TEST_RUNNER] },
      expect: t.expect,
      tiers: ['quick', ...ALL],
    });
  // the type-check of a workspace a change reaches, in every tier its tests are in (the tests do not type-check: the
  // runner leaves the test script's `npm run check` to this suite)
  for (const t of TESTS)
    g.suite({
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
      tiers: ['quick', ...ALL],
    });
  // apps/js's package ladder (CTK-JS-001): pinned npm packages (ms … acorn, React's renderToString), each bundled with its
  // driver, captured under node v22.23.5 and run on the ign interpreter; a rung passes when the interpreter prints what
  // node printed. One item per rung, record key `interp` (ign's interpreter: not one of the slow engines of
  // g.onRequest, which are apps/wasm's and the RV32 emulator), and keys `mid`, `wasm`, `native` for the program compiled
  // whole (CTK-JS-003), which fail with the ops that keep it from compiling until CTK-JS-004
  g.suite({
    name: 'ladder/js',
    what: "apps/js's package ladder on the ign interpreter, against node 22",
    cwd: 'apps/js',
    argv: [...NODE, 'ladder/ladder.ts', '--offline', '--work', '{work}'],
    list: [...NODE, 'ladder/ladder.ts', '--list-items'],
    report: 'records',
    arch: ['x64', 'arm64'],
    jobs: 1,
    // with the compiled columns (CTK-JS-004: every rung compiles whole), 92 s and 1.5 GB on bling (j2632, 2026-12-09);
    // with the collector and three compiled rungs, 310 s and 2.5 GB on uu, 172 s on bling (j2949, j2950, r2930)
    minutes: 5.5,
    timeout: 15,
    workspaces: ['apps/js'],
    // runtime/**: the rtq runtime the compiled columns lower (CTK-JS-003); the C compiler for their native code
    inputs: { own: ['package.json', 'src/**', 'runtime/**', 'ladder/**', 'tools/node22.*'], tools: ['node', ...NATIVE_TOOLS] },
    fetch: ['node-22.23.5', 'js-ladder'],
    // the compiled columns (mid, wasm, native): every rung compiles whole since CTK-JS-004, and every rung prints node's
    // output on each engine since CTK-JS-011's library (JSON for cookie, the string methods with regular expressions for
    // semver and acorn, Symbol, Map and Set for React)
    expect: { interp: at(7), mid: at(7), wasm: at(7), native: at(7), front: at(7), 'front-native': at(7) },
    tiers: ALL,
  });
  // the rule that makes ticket folders inert (02-data.ts, g.inert): no workspace's code names a path under ttmp/. It
  // reads every workspace's code, so a change to any selects it (a tenth of a minute)
  g.suite({
    name: 'check/ticket-references',
    what: "no workspace's code names a path under ttmp/ (so a change there selects nothing)",
    cwd: '.',
    argv: [...NODE, 'tools/gate/refs.ts', '--inert', 'ttmp/'],
    report: 'exit',
    arch: ['x64'],
    jobs: 1,
    minutes: 0.1,
    timeout: 5,
    workspaces: TESTS.map(t => t.ws),
    inputs: { own: ['**', '!**/*.md'], paths: GATE_READS },
    expect: { ok: at(1) },
    tiers: ['quick', 'affected', 'full'],
  });
};

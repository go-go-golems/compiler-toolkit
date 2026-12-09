// 30-suites-c.ts — ctk-c's conformance: the C corpora (c-testsuite and GCC's torture tests) on each engine, and
// wasi-libc's own test suite (CTK-018).

import type { GateConfig, Suite } from '@go-go-golems/ctk-gate';
import { ALL, at, C_CORE, LIBC_TEST, NODE, WASI_LIBC } from '#gate/lib.ts';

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
    // elastic (CTK-041): 220 programs in runner processes of 40 (about 2 s of start-up each), 2 to 8 at once
    upTo: 8,
    batch: 40,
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
    // elastic (CTK-041): 1,644 programs in runner processes of 100, 2 to 12 at once. A process costs about 2 s of
    // start-up, then about 30 ms a program (compile and native run, on the laptop): a batch compiles only its own, so
    // the compile, serial in one process, now runs in parallel too
    jobs: 2,
    upTo: 12,
    batch: 100,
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
      upTo: c.upTo,
      batch: c.batch,
      minutes: c.minutes[engine],
      timeout: 30,
      workspaces: ['apps/c'],
      inputs: { own: [...C_CORE, 'corpus/**'], tools: engine === 'native' ? ['node', 'cc'] : ['node'] },
      data: [c.dir, WASI_LIBC],
      expect: { [engine]: at(c.expect[engine]), ...('knownUB' in c && c.knownUB[engine] ? { [`${engine}/known-ub`]: at(c.knownUB[engine]) } : {}) },
      failuresAllowed: 'a corpus has programs ctk-c refuses or that time out on an engine (apps/c/docs/testing.md lists them): the pass count is the gate',
      ...(corpus === 'torture' ? { memoryHeavy: '1,644 programs compiled and run, in batches of 100, up to 12 processes at once' } : {}),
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
  // elastic (CTK-041): 120 tests in runner processes of 30 (about 6 s of start-up each; one runner runs its tests one
  // at a time), 1 to 4 at once
  jobs: 1,
  upTo: 4,
  batch: 30,
  minutes: 2,
  timeout: 15,
  workspaces: ['apps/c'],
  inputs: { own: C_CORE, tools: ['node', 'cc'] },
  data: [WASI_LIBC, LIBC_TEST],
  expect: { native: at(120) },
  tiers: ALL,
};

export default (g: GateConfig) => {
  for (const s of corpusSuites) g.suite(s);
  g.suite(libcTestSuite);
};

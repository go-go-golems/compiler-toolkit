// 45-qjs.ts — CTK-JS-020's gate setup: apps/qjs, a JavaScript compiler made of QuickJS's interpreter specialized on a
// program's bytecode (design-doc/01-intern-guide-quickjs-futamura.md, chapter 10). Linked for a worktree as
// .gate.d/45-qjs.local.ts:
//
//   npm run gate -- link ttmp/2026/12/11/CTK-JS-020--…/gate        (npm run gate -- unlink before the pull request)
//
// What it declares, once apps/qjs is a workspace (phase A's first step creates apps/qjs/package.json; the gate refuses
// a suite whose workspace does not exist, so before that the script declares nothing):
//
//   test/apps/qjs        the workspace's own tests, one item per test file, checks off only (its npm test script runs
//                        them once: they compile QuickJS, and a second pass under TK_CHECKS doubles minutes for no
//                        coverage the toolkit's own suites lack)
//   typecheck/apps/qjs   npm run check (tsc)
//   qjs/corpus           apps/js's corpus programs (apps/js/corpus/*.js) through QuickJS on ctk-c, natively: `interp`
//                        (QuickJS's interpreter) and, from phase B, `spec` (the functions specialized), each program's
//                        stdout against node's (corpus/<name>.stdout). Items `<engine>/<program>`
//   test262/qjs          test262's language tests (the pinned commit of CTK-JS-019) through QuickJS on ctk-c,
//                        natively: `interp` on every test, `spec` (from phase D) on a sample. A baseline: failures are
//                        allowed, the count passed must not fall. Items `<engine>/<test path>`
//   qjs-quickjs (fetch)  QuickJS 2026-06-04 extracted with apps/qjs's annotation patch, into $CTK_THIRD_PARTY
//                        (apps/qjs/tools/fetch.ts: apps/c's fetchProject on apps/qjs/quickjs/manifest.json)
//   qjs-test262 (fetch)  test262 at TEST262_COMMIT into $CTK_THIRD_PARTY/test262-<12> (apps/qjs/tools/test262.ts
//                        fetch; the same commit and digest as CTK-JS-019's js-test262, so both fetch the same directory)
//
// Joins (docs/config-api.md §6): qjs/corpus to `test` (a few minutes; the one end-to-end check while iterating), and
// qjs/corpus and test262/qjs to `checkpoint`, both `reached`: any change to apps/qjs or to what it depends on (apps/c,
// packages/mid, packages/backend, apps/wasm, the toolkit) selects them. test/apps/qjs and typecheck/apps/qjs need no
// join: the event table's own rows take test/* (own, and reached at checkpoint) and typecheck/* (reached).
//
// Expectations start at 1 and are raised to the measured counts as each phase lands (the guide's §11 says
// when); a key is added when its engine first reports (`spec` in phase B for the corpus, phase D for test262): a key
// with no record fails the suite.
//
// Before the pull request (the guide's §10.7): move what main needs into .gate.d/ as a regular numbered file (apps/qjs
// into 10-suites-packages.ts's TESTS, the rest as .gate.d/47-qjs.ts), then `npm run gate -- unlink`.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { GateConfig, Suite } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE, TEST_RUNNER, WASI_LIBC } from '#gate/lib.ts';

const WS = 'apps/qjs';

/** the counts that must pass, per record key; raised as the phases land (the guide's §11). Phase A (build diary step
 * 3): apps/qjs's 7 tests; the corpus 37 of 56 on interp (the other 19 are QuickJS's own output, the same from a gcc
 * build: tools/corpus.ts's KNOWN_GAPS); test262 17,994 of 18,229 on interp (the 235 others fail on a gcc build too) */
const EXPECT = {
  tests: { 'checks-off': at(7) },
  corpus: { interp: at(37) },
  test262: { interp: at(17994) },
};

/** what the runners of apps/qjs read of the workspace: not its documents or tests */
const OWN = ['package.json', 'src/**', 'c/**', 'quickjs/**', 'tools/**'];

/** the patched extraction's directory name, as apps/c/realworld/manifest.ts's loadProject makes it */
function quickjsExtraction(root: string): { dir: string; pin: string } | null {
  const ours = join(root, WS, 'quickjs');
  const file = join(ours, 'manifest.json');
  if (!existsSync(file)) return null;
  const m = JSON.parse(readFileSync(file, 'utf8')) as { name: string; version: string; archives: { sha256: string }[]; patches?: string[] };
  let dir = `${m.name}-${m.version}`;
  if (m.patches?.length) {
    const h = createHash('sha256');
    for (const x of m.patches) h.update(readFileSync(join(ours, x.slice(5)))).update('\0');
    dir += `-patched-${h.digest('hex').slice(0, 12)}`;
  }
  return { dir, pin: m.archives.map(a => a.sha256).join('+') };
}

const corpus: Suite = {
  name: 'qjs/corpus',
  what: "apps/js's corpus through QuickJS on ctk-c, natively: interpreted, and with its functions specialized; stdout against node's",
  engine: 'native',
  cwd: WS,
  argv: [...NODE, 'tools/corpus.ts', '--jobs', '{jobs}', '--work', '{work}'],
  list: [...NODE, 'tools/corpus.ts', '--list-items'],
  report: 'records',
  arch: ['x64', 'arm64'],
  jobs: 2,
  upTo: 8,
  minutes: 2,
  timeout: 20,
  workspaces: [WS],
  inputs: { own: OWN, paths: ['apps/js/corpus/*.js', 'apps/js/corpus/*.stdout'], tools: NATIVE_TOOLS },
  data: [WASI_LIBC],
  fetch: ['qjs-quickjs'],
  failuresAllowed: 'a corpus program QuickJS does not run as node does (an engine-specific output) is a known gap, listed in the runner; the counts are the gate',
  expect: EXPECT.corpus,
  tiers: ALL,
};

const test262: Suite = {
  name: 'test262/qjs',
  what: "test262's language tests through QuickJS on ctk-c, natively: interpreted, and a sample specialized; a baseline that must not fall",
  engine: 'native',
  cwd: WS,
  argv: [...NODE, 'tools/test262.ts', '--jobs', '{jobs}', '--work', '{work}'],
  list: [...NODE, 'tools/test262.ts', '--list-items'],
  report: 'records',
  arch: ['x64', 'arm64'],
  jobs: 4,
  upTo: 12,
  minutes: 6,
  timeout: 40,
  workspaces: [WS],
  inputs: { own: OWN, tools: NATIVE_TOOLS },
  data: [WASI_LIBC],
  fetch: ['qjs-quickjs', 'qjs-test262'],
  failuresAllowed: 'a conformance baseline (CTK-JS-020): what QuickJS 2026-06-04 fails at this test262 commit, and what the specialized path cannot compile yet; the count passed must not fall',
  expect: EXPECT.test262,
  tiers: ALL,
};

export default async (g: GateConfig) => {
  if (!existsSync(join(g.root, WS, 'package.json'))) return;
  const q = quickjsExtraction(g.root);
  g.fetch({ name: 'qjs-quickjs', what: "QuickJS 2026-06-04 with apps/qjs's annotation patch (apps/qjs/tools/fetch.ts)", argv: ['node', '--conditions=ctk-source', `${WS}/tools/fetch.ts`], ...(q ? { dir: q.dir } : {}) });
  const pinFile = join(g.root, WS, 'tools/test262-pin.ts');
  const t = existsSync(pinFile) ? ((await import(pathToFileURL(pinFile).href)) as { TEST262_SHA256: string; TEST262_DIR: string }) : null;
  g.fetch({ name: 'qjs-test262', what: "test262's harness and language tests at CTK-JS-019's pinned commit (apps/qjs/tools/test262.ts fetch)", argv: ['node', '--conditions=ctk-source', `${WS}/tools/test262.ts`, 'fetch'], timeout: 15, ...(t ? { dir: t.TEST262_DIR } : {}) });
  g.dataPins(() => ({ ...(q ? { 'qjs-quickjs': q.pin } : {}), ...(t ? { 'qjs-test262': t.TEST262_SHA256 } : {}) }));

  // the workspace's tests and type-check, in the shape of 10-suites-packages.ts's TESTS (move it there before the PR)
  g.suite({
    name: `test/${WS}`,
    what: `the tests of ${WS}, as its npm test runs them, per file`,
    cwd: WS,
    argv: ['node', '../../tools/gate/node-tests.ts', '--jobs', '{jobs}'],
    list: ['node', '../../tools/gate/node-tests.ts', '--list-items'],
    report: 'records',
    arch: ['x64'],
    jobs: 2,
    upTo: 16,
    batch: 1,
    minutes: 3,
    timeout: 20,
    workspaces: [WS],
    data: [WASI_LIBC],
    fetch: ['qjs-quickjs'],
    inputs: { tools: NATIVE_TOOLS, paths: TEST_RUNNER },
    expect: EXPECT.tests,
    tiers: ['quick', ...ALL],
  });
  g.suite({
    name: `typecheck/${WS}`,
    what: `npm run check in ${WS}`,
    cwd: WS,
    argv: ['npm', 'run', 'check'],
    report: 'exit',
    arch: ['x64'],
    jobs: 1,
    minutes: 0.2,
    timeout: 10,
    workspaces: [WS],
    inputs: { own: ['**', '!**/*.md'], npm: true, tools: NATIVE_TOOLS },
    expect: { ok: at(1) },
    tiers: ['quick', ...ALL],
  });
  g.suite(corpus);
  g.suite(test262);

  g.join('test', { suites: ['qjs/corpus'], when: 'reached', strength: 'required', why: "apps/js's corpus through QuickJS on ctk-c, interpreted and specialized (CTK-JS-020)" });
  g.join('checkpoint', { suites: ['qjs/corpus', 'test262/qjs'], when: 'reached', strength: 'required', why: "the corpus and test262's baseline through QuickJS on ctk-c (CTK-JS-020)" });
};

// 47-qjs.ts — apps/qjs (CTK-JS-020): a JavaScript compiler made of QuickJS's interpreter specialized on a program's
// bytecode, the first Futamura projection (its design-doc/01, chapter 10). Its workspace tests and type-check are
// 10-suites-packages.ts's TESTS; this file declares its data and its two conformance suites:
//
//   qjs/corpus           apps/js's corpus programs (apps/js/corpus/*.js) through QuickJS on ctk-c, natively: `interp`
//                        (QuickJS's interpreter, stdout against node's) and `spec` (the program built with its
//                        functions in phase B's subset specialized by packages/mid's specializeMid, stdout against
//                        interp's). Items `<engine>/<program>`
//   test262/qjs          test262's language tests (CTK-JS-019's pinned commit and selection) through QuickJS on ctk-c,
//                        natively: `interp` on every test. A baseline: failures are allowed, the count passed must not
//                        fall. Items `<engine>/<test path>`
//   qjs-quickjs (fetch)  QuickJS 2026-06-04 extracted with apps/qjs's patch, into $CTK_THIRD_PARTY (apps/qjs/tools/fetch.ts)
//   qjs-test262 (fetch)  test262 at apps/qjs/tools/test262-pin.ts's commit (the same commit and digest as CTK-JS-019's)
//
// Joins, for a change to apps/qjs itself (`own`): qjs/corpus to `test`, qjs/corpus and test262/qjs to `checkpoint`. A
// change to the compiler it builds with (apps/c, packages/mid, packages/backend, apps/wasm, the toolkit) gets both at
// `pr`, which takes every suite a change reaches: a spec item is a build of QuickJS, and the specializer's own tests
// are apps/c's.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { GateConfig, Suite } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE, WASI_LIBC } from '#gate/lib.ts';

const WS = 'apps/qjs';

/** the counts that must pass, per record key. CTK-JS-020's build diary: the corpus 37 of 56 on interp (the other 19
 * are QuickJS's own output, the same from a gcc build: tools/corpus.ts's KNOWN_GAPS), 55 on spec (all that QuickJS
 * compiles: maps.js is V8 natives syntax); test262 17,994 of 18,229 on interp (the 235 others fail on a gcc build too) */
const EXPECT = {
  corpus: { interp: at(37), spec: at(55) },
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
  // a spec item builds QuickJS with the program: about 35 s and 4 GB each (laptop, CTK-JS-020)
  upTo: 6,
  minutes: 15,
  timeout: 90,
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

  g.suite(corpus);
  g.suite(test262);

  g.join('test', { suites: ['qjs/corpus'], when: 'own', strength: 'required', why: "apps/js's corpus through QuickJS on ctk-c, interpreted and specialized (CTK-JS-020)" });
  g.join('checkpoint', { suites: ['qjs/corpus', 'test262/qjs'], when: 'own', strength: 'required', why: "the corpus and test262's baseline through QuickJS on ctk-c (CTK-JS-020)" });
};

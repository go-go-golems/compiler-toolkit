// 46-js-front-end.ts — apps/js's own front end (CTK-JS-019 design-doc/01 §4, §5) in the gate: two suites and a fetch.
//
//   - `front/js`: the corpus compiled from source by src/front (tools/front-check.ts), each program on ign's interpreter
//     and compiled whole on native code, against node's output (corpus/<name>.stdout). Items `<program>/<engine>`,
//     keys `ign` and `native`. conversions.js fails on native (BigInt, which the compiled runtime has not; the listing
//     path does not compile it whole either).
//   - `test262/js`: test262's test/language through our front end (tools/test262.ts) on ign and native, one item per
//     test file and engine; a baseline: failures are allowed, the count passed must not fall (`min`).
//   - `js-test262`: test262 at its pinned commit, fetched on whichever host runs a job (git, shallow and sparse, checked
//     by a SHA-256 over the files: tools/test262.ts).
// Both join `test` and `checkpoint` when apps/js is reached.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { GateConfig, Suite } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

const front: Suite = {
  name: 'front/js',
  what: "apps/js's corpus compiled by its own front end, on ign and native, against node's output",
  cwd: 'apps/js',
  argv: [...NODE, 'tools/front-check.ts', '--jobs', '{jobs}', '--work', '{work}'],
  list: [...NODE, 'tools/front-check.ts', '--list-items'],
  report: 'records',
  arch: ['x64', 'arm64'],
  jobs: 2,
  upTo: 8,
  minutes: 4,
  timeout: 30,
  workspaces: ['apps/js'],
  inputs: { own: ['package.json', 'src/**', 'runtime/**', 'tools/front-check.ts', 'corpus/**'], tools: NATIVE_TOOLS },
  failuresAllowed: 'conversions.js on native: BigInt, which the compiled runtime has not yet',
  expect: { ign: at(56), native: at(55) },
  tiers: ALL,
};

const test262 = (ign: number, native: number): Suite => ({
  name: 'test262/js',
  what: "test262's language tests through apps/js's own front end, on ign and native: a baseline that must not fall",
  cwd: 'apps/js',
  argv: [...NODE, 'tools/test262.ts', '--jobs', '{jobs}', '--work', '{work}'],
  list: [...NODE, 'tools/test262.ts', '--list-items'],
  report: 'records',
  arch: ['x64', 'arm64'],
  jobs: 4,
  upTo: 12,
  minutes: 30,
  timeout: 120,
  workspaces: ['apps/js'],
  inputs: { own: ['package.json', 'src/**', 'runtime/**', 'tools/test262.ts'], tools: NATIVE_TOOLS },
  fetch: ['js-test262'],
  failuresAllowed: 'a conformance baseline (CTK-JS-019): what the front end and the runtime cannot run yet; the count passed must not fall',
  expect: { ign: at(ign), native: at(native) },
  tiers: ALL,
});

export default async (g: GateConfig) => {
  const file = join(g.root, 'apps/js/tools/test262-pin.ts');
  const t = existsSync(file) ? ((await import(pathToFileURL(file).href)) as { TEST262_SHA256: string; TEST262_DIR: string }) : null;
  g.fetch({ name: 'js-test262', what: "test262's harness and language tests at a pinned commit (apps/js/tools/test262.ts)", argv: ['node', '--conditions=ctk-source', 'apps/js/tools/test262.ts', 'fetch'], timeout: 15, ...(t ? { dir: t.TEST262_DIR } : {}) });
  if (t) g.dataPins(() => ({ 'js-test262': t.TEST262_SHA256 }));
  g.suite(front);
  // the baseline (CTK-JS-019 diary step 5): ign 9,688 of 18,229, native 1,163 of its sample of 2,279
  g.suite(test262(9688, 1163));
  g.join('test', { suites: ['front/js'], when: 'reached', strength: 'required', why: "the corpus through apps/js's own front end (CTK-JS-019)" });
  g.join('test', { suites: ['test262/js'], when: 'reached', strength: 'required', why: "test262's baseline through apps/js's own front end (CTK-JS-019)" });
  // a join to `test` does not carry to `checkpoint`: the same rows there
  g.join('checkpoint', { suites: ['front/js', 'test262/js'], when: 'reached', strength: 'required', why: "the corpus and test262's baseline through apps/js's own front end (CTK-JS-019)" });
};

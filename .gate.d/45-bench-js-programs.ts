// 45-bench-js-programs.ts — tools/bench-js's real programs in the gate (CTK-JS-016 design-doc/01 §4, the user's Q6):
// the Octane files as a fetch (`js-octane`, tools/bench-js/programs/octane.ts: pinned, sha256-checked, downloaded on
// each host that runs a job), their pin, and a suite of their own, `bench-js-programs`: `bench.ts check --workloads
// programs`, every JS build of every program at its check size against node 22.23.5's output. A suite of its own
// because its compiles are the longest of the JS suites (React's, acorn's, crypto's); from `checkpoint` on, as
// bench-js. Its timeout was cut from 120 to 60 minutes once the native compile became linear in function size.
// Elastic (`jobs` to `upTo`, `{jobs}`): bench.ts builds `{jobs}` programs at once, each in a process with an 8 GB heap
// (tools/bench-js/js.ts's BUILD_HEAP_MB); `upTo` 4 keeps that ceiling, 32 GB, inside the free memory of uu (about
// 42 GB) and bling (about 80 GB). One program's build has reached 4 GB of heap (CTK-JS-017's inlining, before the
// build kept only what it reads), about 6 GB of RSS

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { GateConfig, Suite } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';

/** the programs of the set and the startup program, per build: tools/bench-js/js.ts's JS_WORKLOADS of kind program */
const PROGRAMS = 11;
const JS_BUILDS = ['node', 'node-sparkplug', 'node-jitless', 'ours', 'ours-wasm', 'ign', 'ours-pgo', 'ours-pgo-wasm', 'ours-front'];

const suite: Suite = {
  name: 'bench-js-programs',
  what: "tools/bench-js check --workloads programs: every JS build of every real program against node 22.23.5's output",
  cwd: '.',
  argv: [...NODE, 'tools/bench-js/bench.ts', 'check', '--workloads', 'programs', '--jobs', '{jobs}', '--work', '{work}'],
  list: [...NODE, 'tools/bench-js/bench.ts', 'check', '--workloads', 'programs', '--list-items'],
  report: 'records',
  arch: ['x64', 'arm64'],
  jobs: 2,
  upTo: 4,
  minutes: 20,
  timeout: 60,
  workspaces: ['tools/bench-js'],
  fetch: ['node-22.23.5', 'js-ladder', 'js-octane'],
  inputs: { tools: NATIVE_TOOLS },
  expect: Object.fromEntries(JS_BUILDS.map(b => [b, at(PROGRAMS)])),
  tiers: ALL,
};

export default async (g: GateConfig) => {
  const file = join(g.root, 'tools/bench-js/programs/octane.ts');
  const octane = existsSync(file) ? ((await import(pathToFileURL(file).href)) as { octanePin: () => string; octaneDir: () => string }) : null;
  g.fetch({ name: 'js-octane', what: 'the Octane benchmark files of tools/bench-js\'s programs, pinned by sha256 (tools/bench-js/programs/octane.ts)', argv: ['node', 'tools/bench-js/programs/octane.ts'], ...(octane ? { dir: octane.octaneDir() } : {}) });
  if (octane) g.dataPins(() => ({ 'js-octane': octane.octanePin() }));
  g.suite(suite);
  g.join('checkpoint', { suites: ['bench-js-programs'], when: 'reached', strength: 'required', why: "the real programs' outputs against node 22's on every JS build (CTK-JS-016)" });
};

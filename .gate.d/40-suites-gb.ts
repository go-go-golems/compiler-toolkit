// 40-suites-gb.ts — apps/gb (CTK-022): checks beyond its npm test.

import type { GateConfig, Suite } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';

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

export default (g: GateConfig) => {
  for (const s of gbSuites) g.suite(s);
};

// suite-of-your-own.test.ts — docs/config-api.md §11's example, as the page prints it: a ticket's script linked into a
// copy of this repository's configuration, loaded and planned (CTK-033 D1). The page and the test cannot drift apart:
// the script is read from between the page's example markers.
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { describeConfig, link, loadConfig, parseName } from '../load.ts';
import { catalogueOf } from '../src/catalogue.ts';
import { changeOf, plan } from '../src/plan.ts';
import { REPO } from './repo.ts';

const page = readFileSync(new URL('../docs/config-api.md', import.meta.url), 'utf8');
const block = /<!-- example:suite-of-your-own -->\n```ts\n([\s\S]*?)```\n<!-- \/example:suite-of-your-own -->/.exec(page)?.[1];
const tmp = mkdtempSync(join(tmpdir(), 'gate-own-suite-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

/** this repository as seen from a worktree with the page's script linked: the tracked .gate.d/ and package.json copied
 * (so #gate/* resolves to the copy), everything else linked to the real tree */
function worktree(): string {
  const root = join(tmp, 'repo');
  mkdirSync(join(root, '.gate.d'), { recursive: true });
  for (const n of readdirSync(REPO)) if (!['.gate.d', 'package.json', 'ttmp', '.git'].includes(n)) symlinkSync(join(REPO, n), join(root, n));
  copyFileSync(join(REPO, 'package.json'), join(root, 'package.json'));
  for (const n of readdirSync(join(REPO, '.gate.d')))
    if (!parseName(n)?.local && statSync(join(REPO, '.gate.d', n)).isFile()) copyFileSync(join(REPO, '.gate.d', n), join(root, '.gate.d', n));
  const ticket = join(root, 'ttmp/2026/12/08/CTK-123--wasm-memory64');
  mkdirSync(join(ticket, 'gate'), { recursive: true });
  writeFileSync(join(ticket, 'gate/45-m64-spec.ts'), block!);
  assert.deepEqual(link(root, [ticket]), [{ name: '45-m64-spec.local.ts', target: 'ttmp/2026/12/08/CTK-123--wasm-memory64/gate/45-m64-spec.ts' }]);
  return root;
}

test('config-api §11: the page\'s own script loads from a ticket\'s folder at number 45, joins test and checkpoint, and plans its suite (CTK-033 D1)', async () => {
  assert.ok(block, 'docs/config-api.md has the example between its markers');
  const config = await loadConfig(worktree());
  assert.match(describeConfig(config)[0]!, /45-m64-spec\.local\.ts -> ttmp\/2026\/12\/08\/CTK-123--wasm-memory64\/gate\/45-m64-spec\.ts/);
  assert.deepEqual(config.suites.filter(s => s.name.endsWith('-m64')).map(s => [s.name, s.fetch, s.expect]), [
    ['spec/native-m64', ['m64-spec'], { m64: { min: 98 } }],
    ['spec/interp-m64', ['m64-spec'], { m64: { min: 98 } }],
  ]);
  // the script's own joins (the tracked configuration may join suites of its own, e.g. 37-suites-js-gc.ts)
  assert.deepEqual(config.joins.filter(j => j.file.endsWith('.local.ts')).map(j => [j.event, j.file]), [['test', '45-m64-spec.local.ts'], ['checkpoint', '45-m64-spec.local.ts']]);
  const cat = catalogueOf(config);
  const change = changeOf(cat, ['apps/wasm/src/spec/main.ts'], new Map());
  const at = (event: 'test' | 'checkpoint' | 'pr', o: { also?: string[] } = {}) => plan({ event, change, inputs: () => 'in', tree: 'T', cat, ...o });
  for (const event of ['test', 'checkpoint'] as const) {
    const p = at(event);
    const m64 = p.picks.filter(x => x.family.suite?.name.endsWith('-m64'));
    assert.deepEqual(m64.map(x => [x.family.suite!.name, x.strength, x.why]), [['spec/native-m64', 'required', 'the memory64 spec suite (CTK-123) (g.join in 45-m64-spec.local.ts)']], event);
    // the table's own rows still decide the rest: spec/native is taken by its row, before the joined one
    assert.ok(p.picks.some(x => x.family.suite?.name === 'spec/native'), event);
  }
  // the interpreter's suite only on request: --also adds it beside the plan
  assert.deepEqual(at('test', { also: ['spec/interp-m64'] }).picks.filter(x => x.family.suite?.name.endsWith('-m64')).map(x => x.family.suite!.name).sort(), ['spec/interp-m64', 'spec/native-m64']);
  // the submission's note for a fetch no host has yet comes from the driver (remote.test.ts, CTK-033 B1); the page
  // quotes its form
  assert.match(page, /spec\/native-m64: fetch\s+m64-spec \(…\) runs before its jobs,\s+on each host that runs\s+one: no host has its data yet/);
});

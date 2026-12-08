// The checked rule that makes ttmp/ inert: no workspace's code names a path under ttmp/ (refs.ts).

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { ticketReferences, withoutComments } from '../refs.ts';

const tmp = mkdtempSync(join(tmpdir(), 'ctk-gate-refs-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

test('comments are blanked, strings and lines kept', () => {
  const src = "const a = 'ttmp/x'; // see ttmp/y\n/* ttmp/z\n */ const u = 'https://example.org/a';\n";
  const out = withoutComments(src);
  assert.equal(out.split('\n').length, src.split('\n').length);
  assert.match(out, /'ttmp\/x'/);
  assert.doesNotMatch(out, /ttmp\/[yz]/);
  assert.match(out, /'https:\/\/example.org\/a'/);
  assert.doesNotMatch(withoutComments('x=1 # ttmp/a\necho "ttmp/b"\n', true), /ttmp\/a/);
});

test('a planted reference fails the check; a comment or a document does not', () => {
  const repo = join(tmp, 'repo');
  mkdirSync(join(repo, 'apps/q/test'), { recursive: true });
  writeFileSync(join(repo, 'package.json'), JSON.stringify({ name: 'r', workspaces: ['apps/*'] }));
  writeFileSync(join(repo, 'apps/q/package.json'), JSON.stringify({ name: 'q' }));
  writeFileSync(join(repo, 'apps/q/README.md'), 'See ttmp/2026/12/05/CTK-003--q/design.md\n');
  writeFileSync(join(repo, 'apps/q/test/a.test.ts'), '// written for ttmp/2026/12/05/CTK-003--q (history)\nexport const x = 1;\n');
  assert.deepEqual(ticketReferences(repo, 'ttmp/'), []);
  writeFileSync(join(repo, 'apps/q/test/b.test.ts'), "const script = new URL('../../../ttmp/2026/12/05/CTK-003--q/scripts/03.mjs', import.meta.url);\n");
  assert.deepEqual(ticketReferences(repo, 'ttmp/'), ["apps/q/test/b.test.ts:1: const script = new URL('../../../ttmp/2026/12/05/CTK-003--q/scripts/03.mjs', import.meta.url);"]);
});

test('a line declared in NAMES passes; a declaration that matches nothing is stale', () => {
  const repo = join(tmp, 'names');
  mkdirSync(join(repo, 'tools/b'), { recursive: true });
  writeFileSync(join(repo, 'package.json'), JSON.stringify({ name: 'r', workspaces: ['tools/*'] }));
  writeFileSync(join(repo, 'tools/b/package.json'), JSON.stringify({ name: 'b' }));
  writeFileSync(join(repo, 'tools/b/copy.sh'), "rsync --exclude 'ttmp/**/sources' a b\n");
  const names = [{ file: 'tools/b/copy.sh', text: "--exclude 'ttmp/**/sources'", why: 'an exclude' }];
  assert.deepEqual(ticketReferences(repo, 'ttmp/', undefined, names), []);
  assert.match(ticketReferences(repo, 'ttmp/')[0]!, /^tools\/b\/copy.sh:1: /);
  writeFileSync(join(repo, 'tools/b/copy.sh'), 'rsync a b\n');
  assert.deepEqual(ticketReferences(repo, 'ttmp/', undefined, names), ['stale: tools/b/copy.sh no longer has "--exclude \'ttmp/**/sources\'" (refs.ts NAMES)']);
});

// this repository's own check is the suite check/ticket-references (it reads every workspace's code: not a unit test's input)

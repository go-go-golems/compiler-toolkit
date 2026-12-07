// The checked readers of the repository's JSON inputs (tools/inputs.ts, compiler/frontend/module.ts asGbLayout): they
// accept the files in git and name the file and the field of one that lacks something.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { asGbLayout, GB_LAYOUT_FIELDS } from '../../compiler/frontend/module.ts';
import { readGames, readGbLayout, readGolden } from '../../tools/inputs.ts';

const repo = fileURLToPath(new URL('../../', import.meta.url));

test('the files in git pass', () => {
  const L = readGbLayout(join(repo, 'compiler', 'gb-layout-rv32.json'));
  assert.deepEqual(Object.keys(L), [...GB_LAYOUT_FIELDS]); // the same object: its fields in the file's order
  assert.equal(readGames(join(repo, 'games.json')).sml.title, 'Super Mario Land');
  for (const g of ['sml', 'metroid2', 'sml2']) assert.equal(readGolden(join(repo, 'tests', 'golden', `${g}.json`)).inputs.cap, 32);
});

test('a layout without a field, or with a field that is not an offset, is refused', () => {
  const L = JSON.parse(readFileSync(join(repo, 'compiler', 'gb-layout-rv32.json'), 'utf8'));
  assert.throws(() => asGbLayout({ ...L, cyc: undefined }, 'x.json'), /x\.json: layout field cyc is undefined, not an offset/);
  assert.throws(() => asGbLayout({ ...L, sp: -2 }, 'x.json'), /layout field sp is -2/);
  assert.throws(() => asGbLayout([1, 2], 'x.json'), /x\.json: not a layout object/);
  assert.equal(asGbLayout({ ...L, extra: 1 }, 'x.json').cyc, L.cyc); // fields beyond the compiler's are allowed
});

test('a games file without a ROM name is refused', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'gbrv-inputs-')), 'games.json');
  writeFileSync(f, JSON.stringify({ sml: { title: 'Super Mario Land' } }));
  assert.throws(() => readGames(f), /games\.json: sml: rom is undefined, not a string/);
});

// Compare the real offline lister with the recorded gate outcomes and Git tree.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contentDigest, fetchTest262, notRun, parseMeta, TEST262_COMMIT, TEST262_SHA256 } from '../../../../../../apps/js/tools/test262.ts';

const { revision, sections, evidence } = JSON.parse(readFileSync(new URL('../sources/test262-snapshot.json', import.meta.url)));
const dir = fetchTest262({ offline: true });
assert.equal(TEST262_COMMIT, revision);
assert.equal(contentDigest(dir), TEST262_SHA256);
const digest = paths => createHash('sha256').update([...paths].sort().join('\n') + '\n').digest('hex');
const paths = readdirSync(join(dir, 'test/language'), { recursive: true })
  .filter(file => file.endsWith('.js')).map(file => 'language/' + file).sort();
assert.equal(paths.length, sections.language.js);
assert.equal(digest(paths), sections.language.pathsSha256);

// Bound stdout by listing every possible path once for each engine.
const maxBuffer = paths.reduce((n, path) => n + Buffer.byteLength('ign/' + path + '\nnative/' + path + '\n'), 0);
const listed = execFileSync(process.execPath, ['--conditions=ctk-source', 'apps/js/tools/test262.ts', '--list-items'],
  { encoding: 'utf8', maxBuffer }).trimEnd().split('\n');
assert.equal(listed.length, new Set(listed).size);
assert.equal(listed.length, evidence.items);
assert.equal(digest(listed), evidence.itemsSha256, 'engine selections changed since ' + evidence.request);
const selected = new Set(listed);
const failed = new Set(evidence.failed);
assert.equal(failed.size, evidence.failed.length);
for (const item of failed) assert.ok(selected.has(item), 'unlisted failure ' + item);

const totals = { skipped: {}, ign: {}, native: {} };
function count(group, key) { group[key] = (group[key] ?? 0) + 1; }
for (const path of paths) {
  const meta = parseMeta(readFileSync(join(dir, 'test', path), 'utf8'));
  const skip = notRun(meta, path);
  const ign = 'ign/' + path, native = 'native/' + path;
  assert.equal(selected.has(ign), !skip, path);
  const early = ['early', 'parse'].includes(meta.negative?.phase);
  const first = skip ?? (failed.has(ign) ? 'fail' : 'pass');
  let second = skip ?? 'not sampled';
  if (skip) {
    assert.ok(!selected.has(native), path);
    count(totals.skipped, skip);
  } else {
    count(totals.ign, first);
    if (selected.has(native)) {
      if (first === 'fail') {
        assert.ok(failed.has(native), path);
        second = 'failed on Ign';
      } else if (early) {
        assert.ok(!failed.has(native), path);
        second = 'parse or early negative';
      } else second = failed.has(native) ? 'native path failed' : 'native path passed';
    }
    count(totals.native, second);
  }
  if (process.argv.includes('--cases')) console.log([path, first, second].join('\t'));
}
const files = Object.fromEntries(Object.entries(sections).map(([name, data]) => [name, data.js]));
const discovered = Object.values(files).reduce((sum, n) => sum + n, 0);
console.log('INVENTORY ' + JSON.stringify({ revision, request: evidence.request, tree: evidence.tree,
  discovered, files, outsideLanguage: discovered - paths.length, ...totals }));

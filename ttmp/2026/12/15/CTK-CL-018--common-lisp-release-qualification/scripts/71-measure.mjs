import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { digest, revision } from './01-archive.mjs';
import { run } from './70-runner.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const lines = text => {
  assert.ok(text.endsWith('\n'));
  return text.slice(0, -1).split('\n').map(line => line.split('\t'));
};

export function measure(cache, history, mode, selection = []) {
  const expected = lines(readFileSync(history, 'utf8')).slice(1);
  assert.equal(expected.length, 21829);
  const order = sha(expected.map(([id]) => id).join('\n'));
  assert.equal(order, '1e110b2456d8ba908584697170d5a2c5143355fd4a23fe0977963d09360200d3');
  const args = [mode, resolve(history), ...selection];
  return run(cache, '71-rt.lisp', args, dir => {
    const read = file => readFileSync(join(dir, file), 'utf8');
    const registry = lines(read('registry')), results = lines(read('results'));
    assert.equal(registry.length, expected.length);
    assert.equal(results.length, expected.length);
    const rows = [], failures = Object.create(null);
    for (const [i, [id, , state]] of expected.entries()) {
      const [actual, disposition, notes, expectedFailure] = registry[i];
      const [completed, outcome] = results[i];
      assert.equal(actual, id);
      assert.equal(completed, id);
      assert.equal(disposition, state);
      const selected = !selection.length || selection.includes(id);
      const run = selected && state === 'pending';
      assert.ok(run ? ['pass','fail','timeout'].includes(outcome) : outcome === 'unrun', id);
      if (outcome === 'timeout') assert.equal(id, 'COPY-SEQ.19');
      if (selected) rows.push([id, state, notes, expectedFailure, outcome]);
      if (outcome === 'fail' && mode !== 'stock') failures[id] = read(i + '.diag');
    }
    assert.equal(rows.length, selection.length || expected.length);
    if (selection.length) assert.deepEqual(rows.map(([id]) => id), selection);
    const flags = read('flags');
    console.log('PROFILE', mode, flags);
    const transcript = mode === 'stock' ? read('transcript') : undefined;
    const scratchFile = selection.length ? existsSync(join(dir, '../sandbox/scratch/foo.txt')) : undefined;
    return { revision, digest, order, mode, flags, rows, failures, transcript, scratchFile };
  });
}

export function publish(data) {
  const raw = Buffer.from(JSON.stringify(data));
  const encoded = gzipSync(raw).toString('base64');
  const frame = 'SBCL-RT ' + sha(raw) + ' ' + encoded;
  // hostd.ts exposes the final MiB of a settled Gate job's log.
  assert.ok(Buffer.byteLength(frame + '\n') < 1 << 20);
  console.log('PAYLOAD json-bytes', raw.length, 'base64-bytes', encoded.length);
  console.log(frame);
}

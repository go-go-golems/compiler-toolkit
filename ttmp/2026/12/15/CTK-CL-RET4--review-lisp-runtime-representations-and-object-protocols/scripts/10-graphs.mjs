// RET4 A. Run through gate/51-graphs.ts. Each line starting with ROW is one CSV record.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { compiler, decode } from '@go-go-golems/ctk-scheme';
import { tk } from '@go-go-golems/compiler-toolkit';
import { Heap, World } from '@go-go-golems/ctk-common-lisp';
import { primitives } from '../../../../../../apps/common-lisp/src/world/primitives.ts';

const vertices = [0, 1, 2];
const bit = i => 1 << i;
const selected = (mask, i) => !!(mask & bit(i));
const count = mask => vertices.filter(i => selected(mask, i)).length;

// Each of three vertices has three possible edges and one root bit.
// Every shortest simple path has at most two edges. No traversal order
// or object identity from either implementation enters this calculation.
function expected(id) {
  const roots = id & 7;
  const rows = vertices.map(i => (id >> (3 + i * 3)) & 7);
  const expand = mask => rows.reduce((out, row, i) => selected(mask, i) ? out | row : out, mask);
  const reached = expand(expand(roots));
  const visible = rows.map((row, i) => selected(reached, i) ? row : 0);
  const n = count(reached);
  const references = visible.reduce((sum, row) => sum + count(row), count(roots));
  return { id, roots, rows, obs: [id, roots, reached, ...visible, references - n, (n * n - n) / 2] };
}
const cases = Array.from({ length: 1 << (3 + 3 * 3) }, (_, id) => expected(id));

// Independently specified examples. Cutting 1 → 2 removes the only
// path from root 0 to vertex 2. A disconnected self-loop stays invisible.
assert.deepEqual(cases[0o0421].obs, [0o0421, 1, 7, 2, 4, 0, 0, 3]);
assert.deepEqual(cases[0o0021].obs, [0o0021, 1, 3, 2, 0, 0, 0, 1]);
assert.deepEqual(cases[0o1241].obs, [0o1241, 1, 5, 4, 0, 1, 1, 1]);

const totals = [];
const csv = ['client,fixture,policy,phase,outcome,allocations,liveWords,copiedBytes,invalidations,elapsed,id,roots,reached,row0,row1,row2,aliases,distinctPairs,before,after,movedWords,reclaimedWords,reclaimedBytes'];
function record(client, policy, fixture, stats) {
  const { obs = Array(8), allocations, liveWords, copiedBytes, before, after, movedWords, reclaimedWords, reclaimedBytes } = stats;
  const phase = fixture === 'graphs' ? 'held' : 'pressure';
  csv.push([client, fixture, policy, phase, 'pass', allocations, liveWords, copiedBytes, '', '',
    ...obs, before, after, movedWords, reclaimedWords, reclaimedBytes].join(','));
}

const world = new World(new Heap({ verify: true }));
const { heap, nil, t } = world;
const eq = primitives(world).get('EQ');
const same = (a, b) => eq([a, b])[0] === t;
const baseline = heap.collect();

function lisp({ id, roots, rows, obs }) {
  const start = heap.describe();
  const objects = heap.scope(keep => vertices.map(() => keep(heap.filled('vector', 3, nil))));
  for (const i of vertices) for (const j of vertices)
    if (selected(rows[i], j)) heap.set(objects[i], j, objects[j]);
  const selectedRoots = objects.map((v, i) => selected(roots, i) ? v : nil);
  const release = heap.roots(() => selectedRoots);
  const before = heap.describe();
  const held = heap.collect();
  const at = 'Common Lisp case ' + id;
  const visible = [0, 0, 0];
  let reached = 0, aliases = 0, distinct = 0;
  const seen = new Map();

  function visit(j, target) {
    if (target === nil) return;
    if (seen.has(j)) {
      if (same(seen.get(j), target)) aliases++;
      return;
    }
    for (const other of seen.values()) if (!same(other, target)) distinct++;
    seen.set(j, target);
    reached |= bit(j);
    for (const i of vertices) {
      const child = heap.get(target, i);
      if (child !== nil) visible[j] |= bit(i);
      visit(i, child);
    }
  }
  for (const j of vertices) visit(j, selectedRoots[j]);
  const mask = selectedRoots.reduce((out, x, j) => x === nil ? out : out | bit(j), 0);
  const actual = [id, mask, reached, ...visible, aliases, distinct];
  assert.deepEqual(actual, obs, at);

  // Stable handles give a second, stronger check including the *absence*
  // of unselected vertices. Host arrays alone are not roots of this heap.
  for (const i of vertices) {
    assert.equal(heap.alive(objects[i]), selected(reached, i), at);
    if (!heap.alive(objects[i])) continue;
    for (const j of vertices)
      assert.equal(heap.get(objects[i], j), selected(rows[i], j) ? objects[j] : nil, at);
  }
  assert.equal(held.objects - baseline.objects, count(reached), at);
  assert.equal(held.usedWords - baseline.usedWords, count(reached) * 4, at);
  assert.ok(held.collections > before.collections, at);
  release();
  const dropped = heap.collect();
  assert.equal(dropped.objects, baseline.objects, at);
  assert.equal(dropped.usedWords, baseline.usedWords, at);
  const stats = {
    obs: actual, before: before.collections, after: held.collections,
    allocations: held.allocations - start.allocations, liveWords: held.usedWords - baseline.usedWords,
    reclaimedWords: held.reclaimedWords - before.reclaimedWords, movedWords: held.movedWords - before.movedWords,
  };
  record('CL', 'verify', 'graphs', stats);
  return stats;
}

function source(name) {
  const file = '10-' + name + '.scm';
  const text = readFileSync(new URL(file, import.meta.url), 'utf8');
  console.log('SHA256', file, createHash('sha256').update(text).digest('hex'));
  return text;
}

const graphs = compiler(source('graphs'), { heap: { stress: true } });
function scheme(policy, reference) {
  const results = [];
  let row;
  const mod = new WebAssembly.Module(graphs.get(policy).wasm());
  const { exports: vm } = new WebAssembly.Instance(mod, { scheme: {
    // Match the Scheme host's %observe identity result. Only the two
    // Boolean markers read counters. All other observations are fixnums.
    '%observe'(word) {
      const value = decode(word);
      if (value === false) {
        row = { obs: [], before: vm.__collections(), reclaimedBytes: vm.__reclaimed() };
        results.push(row);
      } else if (value === true) {
        assert.equal(row.after, undefined, 'duplicate after marker');
        assert.equal(row.obs.length, 0, 'graph read before after marker');
        row.after = vm.__collections();
        row.copiedBytes = vm.__copied();
        row.reclaimedBytes = vm.__reclaimed() - row.reclaimedBytes;
      } else row.obs.push(value);
      return word;
    },
  } });
  assert.equal(decode(vm.main()), cases.length);
  assert.equal(results.length, cases.length);
  // Infer the nonvertex live set from graph 0 without roots and the
  // incremental vertex size from the same graph with only root 0. This
  // checks extra retention without requiring a fixed compiler footprint.
  const empty = results[0].copiedBytes, vertex = results[1].copiedBytes - empty;
  assert.ok(vertex > 0);
  for (const [id, stats] of results.entries()) {
    const at = 'Scheme ' + policy + ' case ' + id;
    assert.ok(stats.after > stats.before, at + ' must collect inside suspend');
    assert.deepEqual(stats.obs, reference[id].obs, at);
    assert.equal(stats.copiedBytes, empty + count(stats.obs[2]) * vertex, at + ' live storage');
    record('Scheme', policy, 'graphs', stats);
  }
  return results;
}

function summary(policy, results) {
  const sum = fn => results.reduce((total, r) => total + fn(r), 0);
  const increments = results.map(r => r.after - r.before);
  const copied = results.map(r => r.copiedBytes);
  totals.push(['GRAPHS', JSON.stringify({
    policy, cases: results.length, vertices: sum(r => count(r.obs[2])),
    aliases: sum(r => r.obs[6]), distinctPairs: sum(r => r.obs[7]),
    collections: sum(r => r.after - r.before), min: Math.min(...increments), max: Math.max(...increments),
    ...('movedWords' in results[0] ? { movedWords: sum(r => r.movedWords), reclaimedWords: sum(r => r.reclaimedWords) }
      : { copiedBytes: [...new Set(copied)].sort((a, b) => a - b), reclaimedBytes: sum(r => r.reclaimedBytes) }),
  })]);
}

// Both clients allocate cycles costing two fields plus a header. The
// existing Scheme pressure fixture uses a 512-byte active budget and
// 4096 trips. Here the same 98,304 bytes exceed that budget 192 times.
const trips = cases.length, heapBytes = 512, wordBytes = 8, pairBytes = 3 * wordBytes;
const cycles = compiler(source('cycles'), { heap: { heapBytes } });
function pressure() {
  const heap = new Heap({ initialWords: heapBytes / wordBytes, maxWords: heapBytes / wordBytes, verify: true });
  const root = heap.cons(heap.integer(BigInt(trips)), nil);
  const release = heap.roots(() => [root]);
  const before = heap.describe();
  for (let n = trips; n > 0; n--) {
    const pair = heap.cons(heap.integer(BigInt(n)), nil);
    heap.set(pair, 1, pair);
    assert.equal(heap.get(pair, 1), pair);
  }
  const last = heap.describe();
  assert.equal(heap.integerValue(heap.get(root, 0)), BigInt(trips));
  assert.equal(heap.get(root, 1), nil);
  assert.ok(last.collections > before.collections + 1);
  assert.ok((last.reclaimedWords - before.reclaimedWords) * wordBytes >= trips * pairBytes - heapBytes);
  const held = heap.collect();
  assert.equal(held.objects, 1);
  release();
  assert.equal(heap.collect().objects, 0);
  const cl = {
    allocations: last.allocations - before.allocations, liveWords: held.usedWords,
    before: before.collections, after: last.collections, reclaimedWords: last.reclaimedWords - before.reclaimedWords,
  };
  record('CL', 'verify', 'cycles', cl);
  totals.push(['CYCLES CL', JSON.stringify(cl)]);

  for (const policy of ['direct', 'checked']) {
    const mod = new WebAssembly.Module(cycles.get(policy).wasm());
    const { exports: vm } = new WebAssembly.Instance(mod);
    assert.equal(decode(vm.main()), trips);
    const stats = { before: 0, after: vm.__collections(), reclaimedBytes: vm.__reclaimed(), copiedBytes: vm.__copied() };
    assert.ok(stats.after > 1);
    assert.ok(stats.reclaimedBytes >= trips * pairBytes - heapBytes);
    assert.ok(stats.copiedBytes >= pairBytes && stats.copiedBytes < heapBytes);
    record('Scheme', policy, 'cycles', stats);
    totals.push(['CYCLES', policy, JSON.stringify(stats)]);
  }
}

console.log('RUNTIME', process.version, process.arch, 'checks', tk.checks());
const reference = cases.map(lisp);
summary('CL', reference);
for (const policy of ['direct', 'checked']) summary(policy, scheme(policy, reference));
pressure();
if (process.argv.includes('--rows')) console.log('ROW ' + csv.join('\nROW '));
for (const line of totals) console.log(...line);

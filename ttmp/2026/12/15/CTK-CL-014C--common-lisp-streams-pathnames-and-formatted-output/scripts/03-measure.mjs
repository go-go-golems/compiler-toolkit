// Use the same Reader grammar with five inputs. Only tools/bench/uu.sh
// enters the timed branch. --probe checks each observation once.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Session, Reader, reader } from '@go-go-golems/ctk-common-lisp';
import { nodeFiles } from '@go-go-golems/ctk-common-lisp/node-files';
import { Machine } from '../../../../../../apps/common-lisp/src/world/machine.ts';
import { Streams } from '../../../../../../apps/common-lisp/src/world/streams.ts';
import { standardNames } from '../../../../../../apps/common-lisp/src/world/names.ts';
import { World } from '../../../../../../apps/common-lisp/src/world/world.ts';

const commit = process.argv[2], probe = commit === '--probe';
const cases = ['text', 'session', 'single-byte', 'scalar', 'filesystem-block'];
const chunks = standardNames.map(name => name + '😀');
const values = [chunks.join('|'), ...chunks];
const text = values.map(x => JSON.stringify(x)).join('\n');
const bytes = new TextEncoder().encode(text);
const root = mkdtempSync(join(tmpdir(), 'ctk-cl-input-'));
const provider = nodeFiles(root);
const s = new Session(), fileWorld = new World(), machine = new Machine(fileWorld), io = new Streams(fileWorld, machine);
writeFileSync(join(root, 'corpus'), bytes);

function trial(kind, inspect) {
  const file = kind !== 'text' && kind !== 'session';
  const w = file ? io.world : s.world, h = w.heap;
  h.collect();
  const initial = h.describe();
  let reads = 0, peak = 0, block = 0, held, following;
  let input, stream, release;
  if (file) {
    const handle = provider.open(['corpus'], { input: true, output: false, exists: 'ERROR', missing: 'ERROR' });
    const read = handle.read.bind(handle);
    // A UTF-8 scalar has up to four bytes. The scalar case leaves
    // blockSize absent so the cursor's provider-neutral default is used.
    block = kind === 'single-byte' ? 1 : kind === 'scalar' ? undefined : handle.blockSize;
    stream = io.open({ ...io.layout(), input: true, output: false, append: false, path: w.nil, truename: w.nil,
      handle: { ...handle, blockSize: block, read(at, target) {
        const count = read(at, target);
        reads++;
        if (inspect && count) peak = Math.max(peak, at + count - io.position(stream));
        return count;
      } } });
    release = h.roots(() => [stream]);
    input = new Reader(w, { stream, peek: () => io.peek(stream), take: () => io.take(stream) });
  } else input = kind === 'text' ? reader(w, text) : s.source(text);

  // Opening and closing the input descriptor are outside the timed loop.
  let forms = 0, checksum = 0, position = 0;
  try {
    const start = probe ? 0 : performance.now();
    for (let form = input.read(); form; form = input.read()) {
      assert.equal(form.start, position);
      assert.equal(form.end, position + values[forms].length + 2);
      assert.equal(h.text(form.value), values[forms]);
      position = form.end + 1;
      checksum += form.end - form.start;
      forms++;
      if (inspect && forms === 1) held = h.collect().usedWords - initial.usedWords;
      if (inspect && forms === 2) following = h.collect().usedWords - initial.usedWords;
    }
    const ms = probe ? undefined : performance.now() - start;
    assert.equal(forms, values.length);
    if (file) assert.equal(io.position(stream), bytes.length);
    const final = h.describe();
    return { kind, forms, checksum, reads, bytes: bytes.length, block: block ?? 4, peak, held, following,
      allocations: final.allocations - initial.allocations, collections: final.collections - initial.collections, ms };
  } finally {
    input.close();
    if (file) { io.close(stream); release(); }
  }
}

try {
  const reverse = cases.slice().reverse();
  const baseline = new Map();
  for (const kind of cases) {
    const result = trial(kind, true);
    console.log(JSON.stringify({ commit, phase: 'inspection', ...result }));
    baseline.set(kind, result);
  }
  assert(baseline.get('single-byte').reads > baseline.get('scalar').reads);
  assert(baseline.get('scalar').reads > baseline.get('filesystem-block').reads);
  if (!probe) {
    for (const kind of reverse) trial(kind, false);
    // CL-014A and CL-014B both alternate two forward/reverse pairs.
    for (const [round, order] of [cases, reverse, cases, reverse].entries()) {
      for (const kind of order) {
        const result = trial(kind, false);
        assert.equal(result.reads, baseline.get(kind).reads);
        console.log(JSON.stringify({ commit, phase: 'timing', round, ...result }));
      }
    }
  }
} finally {
  io.dispose();
  machine.close();
  s.close();
  provider.close();
  rmSync(root, { recursive: true, force: true });
}

import assert from 'node:assert/strict';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Heap, Session, World, native } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const [input, version, backend] = process.argv.slice(2);
const moduleFile = fileURLToPath(import.meta.resolve('@go-go-golems/ctk-common-lisp'));
assert.equal(realpathSync(moduleFile), realpathSync('apps/common-lisp/src/index.ts'));
const s = new Session(new World(new Heap()));
if (backend === 'native') s.use(native(nativeWindow));
try {
  const world = s.world, heap = world.heap;
  s.evaluate(readFileSync(input, 'utf8'), '47-input.lisp');
  const size = 1 << 8;
  for (const kernel of ['SUM-KERNEL', 'LIST-KERNEL']) {
    const before = s.describe();
    const [total] = s.call(world.intern(kernel), heap.integer(BigInt(size)));
    const after = s.describe();
    assert.equal(heap.integerValue(total), BigInt(size * (size - 1) / 2));
    assert.equal(after.native.invocations > before.native.invocations, backend === 'native');
    assert.equal('recoveryWords' in after, version === 'candidate');
    console.log('PILOT', JSON.stringify({ version, backend, kernel, checksum: Number(heap.integerValue(total)),
      heap: heap.collect(), allocations: after.heap.allocations - before.heap.allocations }));
  }
} finally { s.close(); }

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { tk } from '@go-go-golems/compiler-toolkit';
import { Heap, World, Session, printer, native } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

export const backends = ['vm', 'native'];
export const source = file => readFileSync(new URL(file, import.meta.url), 'utf8');
export const charged = ({ usedWords, reclaimedWords }) => usedWords + reclaimedWords;
const host = { arch: process.arch, cpu: cpus()[0]?.model, node: process.version, checks: tk.checks() };
export const emit = (name, data) => console.log(name, JSON.stringify({ ...host, ...data }));

// Every measurement uses the real application session and a named host operation.
// Check entry into generated code separately from the selected backend name.
export function withSession(backend, options, body) {
  const heap = new Heap({ verify: true, ...options });
  const world = new World(heap), s = new Session(world), p = printer(world);
  if (backend === 'native') s.use(native(nativeWindow));
  const display = words => words.map(word => p.print(word));
  const call = (name, ...args) => s.call(world.intern(name), ...args);
  const load = file => s.evaluate(source(file), file);
  try {
    const result = body({ s, heap, world, call, display, load });
    const { native: stats } = s.describe();
    assert.equal(stats.invocations > 0, backend === 'native');
    heap.verify();
    s.platform().assertIdle();
    return result;
  } finally {
    s.close();
    const { programs, native: stats } = s.describe();
    assert.equal(programs, 0);
    assert.equal(stats.liveBytes, 0);
  }
}

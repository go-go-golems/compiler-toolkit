import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bytecodeCompiler, native, reader, World } from '../src/index.ts';
import { web } from './native-web.ts';

test('site replacement cannot omit storage, change the exit graph or reinterpret a guard', () => {
  const world = new World();
  const input = reader(world, '(defun double-it (x) (+ x x))');
  try {
    const form = input.read()!;
    const graph = () => native(web).extend(bytecodeCompiler(world, form), world);
    const badSlot = graph();
    const fn = badSlot.get('sites').functions[1];
    const { locals } = fn.layout;
    assert.ok(locals.size);
    (locals as Map<number, number>).clear();
    assert.throws(() => badSlot.get('mid'), /frame layout/);

    const badCall = graph();
    const { calls } = badCall.get('sites').functions[1];
    const [[pc, name]] = [...calls];
    assert.equal(name, '+');
    (calls as Map<number, string>).set(pc, '-');
    assert.throws(() => badCall.get('mid'), /call guard/);

    const badPoint = graph();
    const { points } = badPoint.get('sites').functions[1];
    const p = points.get(pc)!;
    Object.assign(p, { live: [Number.MAX_SAFE_INTEGER] });
    assert.throws(() => badPoint.get('mid'), /live map/);

    const badProof = graph();
    const candidate = badProof.get('sites').functions[1];
    Object.assign(candidate, { kernel: { ...candidate.kernel, bound: 1n << 62n } });
    assert.throws(() => badProof.get('mid'), /kernel proof/);
  } finally { input.close(); }
});

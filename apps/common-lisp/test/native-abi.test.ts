import assert from 'node:assert/strict';
import { test } from 'node:test';
import { World, bytecodeCompiler, reader } from '../src/index.ts';
import { effect } from '../src/world/native-abi.ts';

test('native operation boundaries preserve resolved function identity and storage', () => {
  const w = new World();
  const input = reader(w, `(let ((x 1) (step 2))
    (flet ((advance (y) (+ y step)))
      (setq x (advance x))
      (values (+ x step) (lambda () (setq x (1+ x))))))`);
  try {
    const program = bytecodeCompiler(w, input.read()!).get('bytecode');
    const instructions = program.functions.flatMap(fn => fn.instructions);
    const calls = instructions.filter(op => op.op === 'call');
    assert.ok(calls.some(op => op.direct === w.cl('+')));
    assert.ok(calls.some(op => op.direct === undefined));
    assert.ok(calls.every(op => effect(program, op) === 'guarded'));
    const kinds = (name: string) => instructions.filter(op => op.op === name).map(op => effect(program, op));
    assert.ok(kinds('bind').includes('service')); // x is captured and assigned
    assert.ok(kinds('bind').includes('direct'));
    assert.ok(kinds('read').includes('service'));
    assert.ok(kinds('read').includes('direct'));
    assert.ok(kinds('set').every(k => k === 'service'));
    assert.deepEqual(kinds('values'), ['direct']);
    assert.ok(kinds('closure').every(k => k === 'service'));
    assert.ok(instructions.every(op => effect(program, op)));
  } finally { input.close(); }
});

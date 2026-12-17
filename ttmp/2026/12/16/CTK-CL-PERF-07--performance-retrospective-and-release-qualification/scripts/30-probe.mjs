import assert from 'node:assert/strict';
import { CompiledFile, Session, verifyBytecode } from '@go-go-golems/ctk-common-lisp';

const session = new Session();
try {
  const file = CompiledFile.decode(session.compile('(defun probe () (flet ((absent () 1)) 42))').encode());
  const load = file.instantiate.bind(file);
  let called = 0;
  file.instantiate = (world, visit) => load(world, graph => {
    const copy = { ...graph.get('bytecode') };
    verifyBytecode(copy);
    graph.set('bytecode', copy);
    assert.equal(graph.get('bytecode'), copy);
    called++;
    console.log(copy.functions.map(f => f.instructions.map(i => i.op).join(' ')));
    return visit(graph);
  });
  session.load(file);
  assert.equal(called, 1);
  const result = session.world.heap.integerValue(session.call(session.world.intern('PROBE'))[0]);
  assert.equal(result, 42n);
  if (process.argv[2] === 'control') assert.equal(result, 41n, 'intentional answer fault');
} finally { session.close(); }

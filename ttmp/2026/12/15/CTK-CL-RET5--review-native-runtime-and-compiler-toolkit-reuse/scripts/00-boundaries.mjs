// Design evidence only. Use public clients; the current implementations
// are the controls against which the review will be evaluated.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compiler, decode } from '@go-go-golems/ctk-scheme';
import { bytecodeCompiler, native, reader, Session } from '@go-go-golems/ctk-common-lisp';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';

for (const route of ['direct', 'checked']) {
  const graph = compiler('(let ((x 6)) (+ x 1))');
  assert(graph.stages().describe().every(s => s.runs === 0));
  const app = graph.get(route);
  const vm = nativeInstance(app.program);
  try {
    const [bits] = vm.invoke('main', [], { params: [], results: ['i64'] });
    assert.equal(decode(bits), 7);
    console.log('scalar', route, String(bits), decode(bits));
  } finally { vm.close(); }
  const wide = compiler('(list (/ 2 6) (expt 2 -70) (+ 1 3/2))').get(route);
  const { exports } = instantiateWeb(wide.wasm());
  const value = exports.main();
  const memory = new DataView(exports.memory.buffer);
  const text = decode(value, memory);
  assert.equal(text, '(1/3 1/1180591620717411303424 5/2)');
  assert.throws(() => decode(value), /expected result memory/);
  assert.throws(() => nativeWindow(wide.program, wide.program.module.funcs.map(() => 0)),
    /requires one memory and no imports/);
  console.log('memory', route, memory.byteLength, wide.program.module.globals.length, wide.program.module.datas.length, text);
}

const session = new Session();
let links = 0, seen = 0;
const entries = [];
const target = native((p, words) => { links++; return nativeWindow(p, words); })
  .observe(e => { seen++; entries.push(e); });
const input = reader(session.world, '(defun example (x) (values (1+ x) x))');
try {
  const g = target.extend(bytecodeCompiler(session.world, input.read()), session.world);
  assert(g.stages().describe().every(s => s.runs === 0));
  const sites = g.get('sites');
  assert.equal(seen+links, 0);
  console.log('lisp', sites.functions.map(f => ({ id:f.id, points:f.points.size,
    resumes:f.resumes.length, words:f.layout.words })));
  session.use(target).evaluate(readFileSync(new URL('../../CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp', import.meta.url), 'utf8'));
  session.use();
  for (const name of ['numeric','counter','visitor','parser','wide','escaped','bytes','defaults']) {
    entries.length = 0;
    // Include the first even and odd loop iteration. No timings here.
    const before = session.describe().native;
    const [v] = session.evaluate('(' + name + '-batch 2)');
    const after = session.describe().native;
    const immediate = entries.filter(e => e.entry === e.pc && !e.misses && e.op !== 'function' && !e.kernel);
    const stops = immediate.reduce((o,e) => { o[e.op]=(o[e.op]??0)+1; return o; }, {});
    console.log(JSON.stringify({ name, value: Number(session.world.heap.integerValue(v)), stops,
      regions: entries.length, immediate: immediate.length, inputs: after.wordsIn-before.wordsIn,
      immediateInputs: immediate.reduce((n,e) => n+e.wordsIn,0) }));
    assert(entries.length && immediate.length);
  }
} finally { input.close(); session.close(); }

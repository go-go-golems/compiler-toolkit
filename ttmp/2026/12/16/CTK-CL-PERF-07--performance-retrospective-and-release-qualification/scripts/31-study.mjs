// Deliberately unclocked. Profile allocation calls and the collector's live
// set without registering the samples as Lisp roots.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CompiledFile, Heap, World, Session, native } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { instrument } from './30-elide.mjs';

const source = readFileSync('ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp','utf8');
const controls = readFileSync(new URL('31-controls.lisp', import.meta.url),'utf8');
const [engine] = process.argv.slice(2);
assert(['vm','native'].includes(engine));
const nativeMode = engine === 'native';

class Census extends Heap {
  sample;
  allocate(kind, fields) {
    const word = super.allocate(kind, fields);
    if (this.sample && kind === 'closure') {
      this.sample.handles.push(word);
      this.sample.words += fields.length + 1;
    }
    return word;
  }
}

function run(transform) {
  const h = new Census(), s = new Session(new World(h));
  const row = { arch:process.arch, version:process.version, engine, transform,
    input:createHash('sha256').update(source).digest('hex') };
  const int = n => h.integer(BigInt(n));
  const call = (name,...args) => s.call(typeof name === 'string' ? s.world.intern(name) : name, ...args);
  const answer = (expected, name,...args) => assert.deepEqual(call(name,...args), [int(expected)]);
  function install(source, file) {
    const bytes = s.compile(source, file).encode();
    const report = { programs:0, functions:0, instructions:0, omitted:{} };
    s.load(instrument(CompiledFile.decode(bytes), transform, report));
    return report;
  }
  try {
    if (nativeMode) s.use(native(nativeWindow));
    row.app = install(source, '40-program.lisp');
    const visitor = s.world.intern('VISITOR-BATCH');
    const expected = n => n * (n - 1) / 2 + n * 16;
    // PERF-05 / CL-016 binding warmup and recorded batch size.
    answer(expected(16), visitor, int(16));
    h.collect();
    h.verify();
    const before = s.describe();
    const sample = { handles:[], words:0 };
    h.sample = sample;
    const [result] = call(visitor, int(256));
    h.sample = undefined;
    const after = s.describe(), live = h.collect();
    h.verify();
    const change = key => after.native[key] - before.native[key];
    row.visitor = {
      result:Number(h.integerValue(result)), closures:sample.handles.length, closureWords:sample.words,
      survivingClosures:sample.handles.filter(w => h.alive(w)).length,
      allocations:after.heap.allocations - before.heap.allocations, collections:after.heap.collections - before.heap.collections,
      liveBefore:before.heap.objects, liveAfter:live.objects, liveWordsBefore:before.heap.usedWords, liveWordsAfter:live.usedWords,
      retainedCode:after.native.liveBytes, linked:after.native.linked,
      instructions:after.instructions-before.instructions, calls:after.calls-before.calls,
      nativeCalls:change('invocations'), nativeSteps:change('steps'), nativeRegions:change('regions'),
      requests:Object.fromEntries(Object.entries(after.native.requests).map(([name,count]) =>
        [name, count - (before.native.requests[name] ?? 0)]).filter(([, n]) => n > 0)),
    };
    console.log('VISITOR', JSON.stringify(row));
    assert.equal(row.visitor.result, expected(256));
    assert.equal(row.visitor.nativeCalls > 0, nativeMode);

    row.controls = install(controls, '31-controls.lisp');
    answer(42,'ORDINARY',s.world.t);
    answer(43,'ORDINARY',s.world.nil);
    answer(42,'ORDINARY-SHADOW');
    answer(1,'INITIALIZER');
    answer(10,'RECURSIVE',int(10));
    answer(42,'DEFAULT-LOCAL');
    answer(42,'INSPECT-METHOD',int(41));
    // Keep both an escaping lexical function and a method continuation
    // across replacement, while names resolve to the current definitions.
    h.scope(keep => {
      const old = keep(call('PRODUCER',int(40))[0]);
      const token = keep(call('EXPORT-NEXT',int(41))[0]);
      h.collect();
      answer(41, old);
      answer(42, token);
      install('(defun producer (x) (lambda () (+ x 10))) (defmethod export-next ((x integer)) (+ x 3))', 'edit.lisp');
      const current = keep(call('PRODUCER',int(40))[0]);
      const next = keep(call('EXPORT-NEXT',int(41))[0]);
      h.collect();
      h.verify();
      answer(42,old);
      answer(50,current);
      answer(42,token);
      answer(44,next);
    });
    // A first-class debugger is an observer even when Lisp has no read.
    let stops = 0;
    s.debug(stop => {
      stops++;
      const frame = stop.frames().describe().find(f => f.name === 'INTERRUPTED');
      assert(frame);
      row.debug = { file:frame.file, pc:frame.pc,
        functions:frame.locals.filter(x => x.kind === 'function').map(x => x.name) };
      h.collect();
      h.verify();
      stop.restarts().get('0').invoke();
    });
    answer(42,'RESUME-INTERRUPTED');
    assert.equal(stops, 1);
    assert.deepEqual(row.debug.functions, transform ? [] : ['ONLY-DEBUG']);
    h.collect();
    h.verify();
  } finally { s.close(); }
  const { linked, released, liveBytes } = s.describe().native;
  assert.equal(linked,released);
  assert.equal(liveBytes,0);
  console.log('CONTROLS',JSON.stringify({engine, transform, ...row.controls, debug:row.debug, linked, released, liveBytes}));
  return row;
}

const control = run(false), candidate = run(true);
const a = control.visitor, b = candidate.visitor;
assert.equal(a.result, b.result);
assert.equal(a.survivingClosures,0);
assert.equal(b.survivingClosures,0);
assert.equal(control.app.functions,candidate.app.functions);
assert.equal(control.app.programs,candidate.app.programs);
assert.deepEqual(candidate.app.omitted, {'CALL-NEXT-METHOD':2,'NEXT-METHOD-P':3});
assert.equal(a.closures,256*7*4);
assert.equal(b.closures,256*7);
assert.equal(a.allocations-b.allocations,256*7*3);
assert.equal(a.closureWords-b.closureWords,256*7*3*4);
if (nativeMode) {
  assert.equal(a.requests.closure, a.closures);
  assert.equal(b.requests.closure, b.closures);
}
console.log('SAVED', engine, a.allocations-b.allocations, 'allocations,', a.closureWords-b.closureWords, 'arena words');

import { definition, fields } from '../src/world/class-forms.ts';
import { classFields } from '../src/world/class-wire.ts';
import { Streams } from '../src/world/streams.ts';
import { Readtable } from '../src/world/readtable.ts';
import { imageFormat } from '../src/world/image.ts';
import { memFS } from '@go-go-golems/ctk-run/wasi';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, Session, World, memoryFiles, onEntry, restore, printer } from '../src/index.ts';
import { fromCore } from '../src/world/bytecode.ts';
import { reindexTable } from '../src/world/hash-tables.ts';
import { decodeArena, encoder } from '../src/world/image-arena.ts';
import { frame, unframe } from '../src/world/artifact.ts';
import { Machine } from '../src/world/machine.ts';
import { BUCKETS, HASH } from '../src/world/table-storage.ts';

test('publishing a pool for restored closures performs no top-level calls', () => {
  const h = new Heap({ stress: true, verify: true }), world = new World(h);
  const m = new Machine(world);
  const graph = fromCore({ bindings: [], lambdas: [{
    params: { required: [], optional: [], aux: [], allowOtherKeys: false }, captures: [],
    body: { tag: 'literal', value: h.integer(42n), context: 'all', span: { file: 'image.lisp', start: 0, end: 1 } },
  }] });
  try {
    h.scope(keep => {
      const pool = keep(h.allocate('vector', graph.get('bytecode').literals));
      m.installPools(new Map([[pool, graph]]));
      h.collect();
      assert.deepEqual(m.definitions().pools.map(p => p.pool), [pool]);
      assert.equal(m.describe().instructions, 0);
      const closure = keep(h.allocate('closure', [0n, pool]));
      assert.deepEqual(m.call(closure, []), [h.integer(42n)]);
    });
    h.collect();
    assert.deepEqual(m.definitions().pools, []);
  } finally { m.close(); }
});

test('host bindings follow names across different registration orders', () => {
  for (const order of [['LEFT','RIGHT'], ['RIGHT','LEFT']]) {
    const w = new World(), m = new Machine(w);
    try {
      for (const x of order) m.procedure(() => [w.intern(x)], x);
      const host = m.hostCode().get('RIGHT')!;
      assert.deepEqual(m.call(host.procedure!, []), [w.intern('RIGHT')]);
      assert.equal(w.heap.get(host.procedure!, 0), host.code);
    } finally { m.close(); }
  }
});

test('rehash restores identity lookup and retains the original table and nodes', () => {
  const s = new Session();
  try {
    const w = s.world, h = w.heap;
    const [table] = s.evaluate(`
      (defparameter *key* (list :key))
      (defparameter *table* (make-hash-table :test 'eq :size 1))
      (setf (gethash *key* *table*) 42)
      *table*`);
    const buckets = h.get(table, BUCKETS), node = h.get(buckets, 0);
    h.set(node, HASH, h.integer(-1n));
    assert.deepEqual(s.evaluate('(gethash *key* *table*)'), [w.nil,w.nil]);
    reindexTable(w, table);
    assert.deepEqual(s.evaluate('(gethash *key* *table*)'), [h.integer(42n), w.t]);
    assert.equal(h.get(table, BUCKETS), buckets);
    assert.equal(h.get(buckets, 0), node);
    h.verify();
  } finally { s.close(); }
});

test('fresh ids preserve a package graph, shared cycles, raw limbs and negative zero', () => {
  const old = new World(), h = old.heap, name = old.makePackage('PRIMARY','P');
  const x = name.intern('X');
  name.export(x);
  old.makePackage('VIEW').use(name);
  old.makePackage('OWNER').import(x);
  const y = old.intern('Y');
  const held = old.retain(h.string('λ🙂'));
  const fields = [1n << 130n, -(1n << 98n), (1n << 63n)-1n, -1n << 63n, 1n << 62n];
  const ratio = h.ratio(17n,-19n);
  old.symbol(y).value.set(ratio);
  const pair = h.cons(x, old.nil);
  old.symbol(x).value.set(pair);
  const data = h.scope(keep => {
    const z = keep(h.float(-0,'double'));
    const complex = keep(h.complex(ratio,h.integer(42n)));
    return h.allocate('vector',[pair,held.get(),z,complex,keep(h.bits('1001')),...fields.map(v=>keep(h.integer(v)))]);
  });
  h.set(pair,1,data);
  old.symbol(x).documentation('function').set(held.get());
  held.release();
  h.collect();

  const bindings = { code:new Map(), methods:new Map() };
  const out = encoder(old,bindings);
  const names = old.saveNames(out.ref);
  const arena = unframe('CL/heap',frame('CL/heap',out.finish()));
  const fresh = new World(new Heap({ stress:true, verify:true })), heap = fresh.heap;
  decodeArena(fresh,bindings,arena, read => fresh.restoreNames(names, read));
  heap.collect();
  const copy = fresh.package('P').find('X')!;
  assert.notEqual(copy,x);
  assert.equal(fresh.package('VIEW').find('X'),copy);
  assert.equal(fresh.package('OWNER').find('X'),copy);
  assert.equal(fresh.symbol(copy).home,fresh.package('PRIMARY'));
  const a = fresh.symbol(copy).value.get(), b = heap.get(a,1);
  assert.equal(heap.get(b,0),a);
  assert.equal(heap.get(a,0),copy);
  assert.equal(heap.get(b,1),fresh.symbol(copy).documentation('function').get());
  assert.equal(heap.text(heap.get(b,1)),'λ🙂');
  assert(Object.is(heap.floatValue(heap.get(b,2)),-0));
  const r = fresh.symbol(fresh.intern('Y')).value.get();
  assert.equal(heap.get(heap.get(b,3),0),r);
  assert.equal(heap.integerValue(heap.get(r,0)),-17n);
  assert.equal(heap.integerValue(heap.get(r,1)),19n);
  assert.equal(heap.get(heap.get(b,4),1),0n);
  fields.forEach((v,i)=>assert.equal(heap.integerValue(heap.get(b,i+5)),v));
  heap.verify();
});

test('arena validation rejects malformed references, limbs, host bindings and tags', () => {
  const bindings = { code:new Map(), methods:new Map() };
  for (const data of [
    [['fixnum','1']], [['integer',['-1']]], [['integer',['9223372036854775808']]],
    [['pair',[0,1]]], [['host','wrong',[]]], [['float','1','single']],
    [['method','missing']], [['symbol','X',null,0]], [['__proto__',[]]],
    [['fixnum','2'],['fixnum','2']], [['ratio',[0,0]]],
  ]) {
    const w = new World();
    assert.throws(() => decodeArena(w,bindings,data,()=>{}));
    w.heap.collect();
    w.heap.verify();
  }
});

test('a saved host closure is resolved against the new registration, never its old number', () => {
  const a = new World(), b = new World(), host = new Machine(a), target = new Machine(b);
  try {
    const src = host.procedure(()=>[a.t], 'test');
    target.procedure(()=>[b.t], 'different');
    const fn = target.procedure(()=>[b.nil], 'test');
    const image = encoder(a, { code: host.hostCode(), methods:new Map() });
    const i = image.ref(src);
    decodeArena(b, { code: target.hostCode(), methods:new Map() }, image.finish(), read => {
      assert.equal(read(i,false),fn);
      assert.deepEqual(target.call(fn,[]),[b.nil]);
    });
    image.ref(host.procedure(()=>[a.nil]));
    assert.throws(()=>image.finish(),/unregistered/);
  } finally { host.close(); target.close(); }
});

test('direct and inherited class slots retain one shared cell across field relocation', () => {
  const d = definition(), e = definition(), cell = { value: 4n };
  d.slots.set(2n, { name: 2n, keys: [], shared: cell });
  e.slots.set(6n, { name: 6n, keys: [], shared: { value: 4n } });
  const layout = { owner: 8n, order: [10n], ...fields([d,e]) };
  const before = classFields(), after = classFields();
  const ref = (x: bigint) => Number(x), move = (i: number) => BigInt(i) + 12n;
  const old = before.layout.write(layout, ref);
  const current = before.definition.write(d, ref);
  const copy = after.layout.read(old, move);
  const direct = after.definition.read(current, move);
  direct.slots.get(14n)!.shared!.value = 20n;
  assert.equal(copy.slots.get(14n)!.shared!.value, 20n);
  assert.equal(copy.slots.get(18n)!.shared!.value, 16n);
  assert.equal(cell.value, 4n);
  assert.throws(() => classFields().definition.read(current, move), /unknown shared slot/);
});

test('stream state drops completed constituents and resumes a terminal chunk without a host read', () => {
  const w = new World(), m = new Machine(w), io = new Streams(w, m), h = w.heap;
  const a = io.inputString(h.string('A')), b = io.inputString(h.string('Bλ'));
  const input = io.group('concatenated', [a,b]);
  const output = io.outputString(), pair = io.pair('echo',input,output);
  const keep = w.retain(pair);
  const terminal = m.value(w.cl('*STANDARD-INPUT*'));
  io.readInput = () => '🎶xy';
  assert.equal(io.take(terminal), '🎶');
  assert.equal(io.take(pair), 'A');
  assert.equal(io.take(pair), 'B');
  h.collect();
  assert.equal(h.alive(a), false);

  const fresh = new World(), vm = new Machine(fresh), streams = new Streams(fresh, vm);
  const bindings = { code:m.hostCode(), methods:new Map() }, enc = encoder(w, bindings);
  const data = io.save(enc.ref), echoId = enc.ref(pair), outId = enc.ref(output), inId = enc.ref(terminal);
  const arena = enc.finish();
  streams.readInput = () => { throw Error('unexpected call to provider'); };
  decodeArena(fresh, { code:vm.hostCode(), methods:new Map() }, arena, read => {
    streams.restore(data, read);
    assert.equal(streams.take(read(echoId,false)), 'λ');
    assert.equal(streams.drain(read(outId,false)), 'ABλ');
    assert.equal(streams.take(read(inId,false)), 'x');
    assert.equal(streams.take(read(inId,false)), 'y');
  });
  assert.equal(io.drain(output), 'AB');
  keep.release();
  io.dispose(); streams.dispose(); m.close(); vm.close();
});

test('readtable entries relocate syntax and Lisp handlers, opaque reader callbacks are rejected', () => {
  const old = new Readtable().case('invert').macro('!', 10n, false).setDispatch('#', 'Q', 12n);
  const data = old.save(Number);
  const table = new Readtable();
  table.restore(data, i => BigInt(i + 2));
  assert.equal(table.caseMode, 'invert');
  assert.equal(table.entry('!')?.read, 12n);
  assert.equal(table.submacro('q'), 14n);
  assert.equal(table.entry('!')?.terminating, false);
  assert.throws(() => old.dispatch('y', () => undefined).save(Number), /unregistered reader callback/);
});

test('session image resumes the next call, never replays initialization, retains old bindings and macros', () => {
  let count = 0;
  const attach = (s: Session) => {
    const { world: w } = s;
    s.platform().install(w.intern('OBSERVE-INIT'), 0, () => {
      count++;
      return [w.heap.integer(40n)];
    });
  };
  const old = new Session();
  attach(old);
  let bytes: Uint8Array;
  try {
    old.evaluate(`(defvar *n* (observe-init))
      (defmacro step-by (k) (list 'incf '*n* k))
      (defun next () "current" (step-by 1))
      (defparameter *old* #'next)
      (next)`);
    assert.deepEqual(old.evaluate('(next)'),[old.world.heap.integer(42n)]);
    const image = old.image().entry('COMMON-LISP-USER','NEXT').doc({ summary: 'Test counter' });
    assert.equal(image.describe().entry?.name, 'NEXT');
    bytes = image.save();
    assert.equal(count, 1);
  } finally { old.close(); }
  assert.throws(() => restore(bytes), /missing or incompatible image binding/);
  const fresh = restore(bytes, attach);
  try {
    assert.equal(count, 1);
    assert.deepEqual(fresh.start(),[fresh.world.heap.integer(43n)]);
    const p = printer(fresh.world);
    const result = fresh.evaluate(`(defun next () (step-by 10))
        (values (funcall *old*) (next) (documentation *old* 'function))`);
    assert.deepEqual(result.map(x => p.print(x)),['44','54','"current"']);
    assert.deepEqual(fresh.start(),[fresh.world.heap.integer(64n)]);
    fresh.world.heap.collect();
    fresh.world.heap.verify();
    assert.equal(count, 1);
  } finally { fresh.close(); }
});

function savedSession(source: string, configure?: (s: Session) => void) {
  const s = new Session();
  try {
    configure?.(s);
    s.evaluate(source);
    return s.image().save();
  } finally { s.close(); }
}

function printed(s: Session, src: string) {
  const p = printer(s.world);
  return s.evaluate(src).map(x => p.print(x));
}

test('saved worlds require the current kernel bindings and built-in type relationships', () => {
  const bytes = savedSession('(defvar *application-state* 23) (define-condition example (warning) ())');
  const body = unframe(imageFormat, bytes);
  assert.throws(() => restore(frame('CTK-IMAGE/2', body)), /artifact format/);
  const s = restore(bytes);
  try {
    assert.deepEqual(printed(s, `(values *application-state* (functionp (macro-function 'step))
      (every #'boundp '(* ** *** + ++ +++ / // /// -))
      (subtypep 'example 'standard-object) (subtypep 'method 'standard-object))`),
      ['23', 'T', 'T', 'T', 'T']);
  } finally { s.close(); }
});

test('obsolete layouts migrate lazily and preserve shared cells, future classes and condition readers', () => {
  const bytes = savedSession(`
    (defvar *updates* 0)
    (defclass base () ((x :allocation :class :initform 7 :accessor x)
                       (y :initform 8 :accessor y)))
    (defclass child (base) ((z :initform 9 :accessor z)))
    (defvar *item* (make-instance 'child))
    (defvar *base* (make-instance 'base))
    (defmethod update-instance-for-redefined-class :after
      ((inst child) added discarded plist &rest args) (incf *updates*))
    (defclass base () ((x :allocation :class :initform 27 :accessor x)
                       (y :initform 28 :accessor y) (p :initform 10 :accessor p)))
    (defclass earlier (later) ((u :allocation :class :accessor u)))
    (define-condition mine (error) ((reason :initarg :reason :reader reason)))
    (defvar *problem* (make-condition 'mine :reason :busy))
    (defstruct point (a 2) (b 3))
    (defvar *point* (make-point :a 4))`);
  const s = restore(bytes);
  try {
    s.world.heap.collect();
    assert.deepEqual(printed(s,`(values *updates* (x *item*) (y *item*) (z *item*) (p *item*) *updates*)`),
      ['0','7','8','9','10','1']);
    assert.deepEqual(printed(s,`(setf (x *base*) 45)
      (defclass later () ((u :allocation :class :initform 21)))
      (values (x *item*) (u (make-instance 'earlier)) (reason *problem*)
              (point-a *point*) (point-b (make-point)))`), ['45','21',':BUSY','4','3']);
    const again = restore(s.image().save());
    try {
      assert.deepEqual(printed(again, '(values (x *item*) *updates* (p *item*))'), ['45','1','10']);
    } finally { again.close(); }
  } finally { s.close(); }
});

test('method identities survive removal, ordered reattachment, dispatch and redefinition', () => {
  const bytes = savedSession(`
    (defgeneric cost (item))
    (defmethod cost ((item t)) 0)
    (defmethod cost ((item integer)) (+ 2 (call-next-method)))
    (defmethod cost :around ((item integer)) (* 3 (call-next-method)))
    (defmethod cost ((item (eql :fixed))) 31)
    (defvar *m* (find-method #'cost nil (list (find-class 'integer))))
    (remove-method #'cost *m*)`);
  const s = restore(bytes);
  try {
    assert.deepEqual(printed(s, '(values (cost 1) (cost :fixed))'), ['0','31']);
    assert.deepEqual(printed(s, `(add-method #'cost *m*)
       (values (cost 1) (eq *m* (find-method #'cost nil (list (find-class 'integer)))))`), ['6','T']);
    assert.deepEqual(printed(s, `(defmethod cost ((i integer)) 9) (cost 1)`), ['27']);
  } finally { s.close(); }
});

test('world liveness excludes externally retained weak targets while preserving strong aliases', () => {
  const s = new Session(), w = s.world, h = w.heap;
  const held = w.retain(h.cons(w.t,w.nil));
  const strong = w.intern('STRONG'), weak = w.intern('WEAK'), other = w.intern('OTHER');
  w.symbol(strong).value.set(h.cons(w.nil,w.t));
  w.symbol(weak).value.set(h.allocate('weak',[held.get()]));
  w.symbol(other).value.set(h.allocate('weak',[w.symbol(strong).value.get()]));
  try {
    const fresh = restore(s.image().save());
    try {
      assert.equal(h.get(w.symbol(weak).value.get(),0),held.get());
      const f = fresh.world, get = (name: string) => f.symbol(f.intern(name)).value.get();
      assert.equal(f.heap.get(get('WEAK'),0), f.nil);
      assert.equal(f.heap.get(get('OTHER'),0), get('STRONG'));
    } finally { fresh.close(); }
  } finally { held.release(); s.close(); }
});

test('restored hash keys, cycles, displaced arrays and captured variables preserve shared storage', () => {
  const bytes = savedSession(`
    (defvar *key* (list :key))
    (setf (cdr *key*) *key*)
    (defvar *table* (make-hash-table :test 'eq))
    (setf (gethash *key* *table*) 17)
    (defvar *base* (vector 1 2 3))
    (defvar *view* (make-array 2 :displaced-to *base* :displaced-index-offset 1))
    (defvar *pair* (let ((i 9)) (cons (lambda () (incf i)) (lambda () i))))`);
  const s = restore(bytes);
  try {
    assert.deepEqual(printed(s,`(setf (aref *view* 0) 73)
      (values (eq (cdr *key*) *key*) (gethash *key* *table*) (aref *base* 1)
              (funcall (car *pair*)) (funcall (cdr *pair*)))`),['T','17','73','10','10']);
  } finally { s.close(); }
});

test('reader functions, formatters, printers and logical translations are reattached', () => {
  const bytes = savedSession(String.raw`
    (defvar *quoted* (get-macro-character #\'))
    (defvar *radix* (get-dispatch-macro-character #\# #\x))
    (set-macro-character #\! (lambda (s c) (declare (ignore s c)) 67))
    (defparameter *write* (formatter "~A + ~A"))
    (set-pprint-dispatch '(eql :special) (lambda (s x) (declare (ignore x)) (write-string "custom" s)) 10)
    (setf (logical-pathname-translations "LIB") '(("**;*.*.*" "/lib/**/*.*")))
    (defvar *out* (make-string-output-stream))
    (write-string "saved" *out*)`);
  const s = restore(bytes);
  try {
    assert.deepEqual(printed(s,String.raw`
      (write-string " text" *out*)
      (values ! (eq *quoted* (get-macro-character #\'))
                (eq *radix* (get-dispatch-macro-character #\# #\x))
                (format nil *write* 20 22) (write-to-string :special :pretty t)
                (namestring (translate-logical-pathname "LIB:FOO.LISP"))
                (get-output-stream-string *out*))`),
      ['67','T','T','"20 + 22"','"custom"','"/lib/foo.lisp"','"saved text"']);
  } finally { s.close(); }
});

test('saving enforces an idle session, reader, file and metadata boundary', () => {
  const s = new Session(), w = s.world;
  try {
    const image = s.image();
    const reader = s.source('123');
    try { assert.throws(() => image.save(), /active source reader/); }
    finally { reader.close(); }
    s.platform().install(w.intern('REENTER'), 0, () => {
      assert.throws(() => image.save(), /already evaluating/);
      return [w.t];
    });
    assert.deepEqual(s.evaluate('(reenter)'), [w.t]);
    const key = w.intern('OPAQUE'), data = w.heap.allocate('record', []);
    w.symbol(key).value.set(data);
    const detach = w.heap.attach(data, () => []);
    assert.throws(() => image.save(), /without an image owner/);
    detach();
    assert.throws(() => image.entry('COMMON-LISP-USER','NO-SUCH-FUNCTION').save(), /missing image entry/);
    s.close();
    assert.throws(() => image.save(), /session is closed/);
  } finally { s.close(); }
});

test('named host requirements include equivalent argument ranges and reject different ones', () => {
  const install = (s: Session, arity: number | [number,number?]) =>
    s.platform().install(s.world.intern('ECHO-PAIR'), arity, args => args);
  const bytes = savedSession('(defvar *echo* #\'echo-pair)', s => install(s, 2));
  assert.throws(() => restore(bytes, s => install(s, [2])), /incompatible image binding/);
  assert.throws(() => restore(bytes, s => install(s, 1)), /incompatible image binding/);
  const s = restore(bytes, s => install(s, [2,2]));
  try { assert.deepEqual(printed(s, '(funcall *echo* :x :y)'), [':X',':Y']); }
  finally { s.close(); }
});

test('restoring modules loaded with REQUIRE preserves them without a new file capability', () => {
  const files = memoryFiles(memFS()), s = new Session().files(files);
  const path = ['meter.lisp'];
  const file = files.open(path, { input: false, output: true, exists: 'SUPERSEDE', missing: 'CREATE' })!;
  file.write(0, new TextEncoder().encode('(defvar *calls* 0) (incf *calls*) (provide :meter)'));
  file.close(false);
  let bytes: Uint8Array;
  try {
    s.platform().modules(() => '/meter.lisp');
    assert.deepEqual(printed(s, '(require :meter) (require :meter) *calls*'),['1']);
    s.evaluate('(defvar *f* (open "/meter.lisp"))');
    assert.throws(() => s.image().save(), /open file stream/);
    s.evaluate('(close *f*)');
    bytes = s.image().save();
  } finally { s.close(); files.close(); }
  const fresh = restore(bytes);
  try {
    assert.deepEqual(printed(fresh, '(require :meter) (values *calls* (open-stream-p *f*) (namestring *f*))'),
      ['1','NIL','"/meter.lisp"']);
  } finally { fresh.close(); }
});

test('optional stream modules preserve bootstrap identity whether required before or after restore', () => {
  for (const loaded of [false,true]) {
    const src = `(require :ctk-gray)
      (defclass sample-source (ctk.gray:fundamental-character-input-stream) ())
      (defvar *source* (make-instance 'sample-source))`;
    const s = restore(savedSession(loaded ? src : 'nil'));
    try {
      if (!loaded) s.evaluate(src);
      assert.deepEqual(printed(s, `(require :ctk-gray)
        (values (typep *source* 'stream) (stream-element-type *source*) (close *source*))`),
        ['T','CHARACTER','T']);
    } finally { s.close(); }
  }
});

test('direct calls observe redefinition and protect packets without reading any source', () => {
  const s = restore(savedSession(`(defun echo (x) (values x (list :old x)))
    (defun no-values () (values))`));
  const w = s.world, h = w.heap, p = printer(w);
  try {
    h.scope(keep => {
      const echo = w.intern('ECHO'), old = keep(s.evaluate("#'echo")[0]);
      s.evaluate('(defun echo (x) (values (list :new x) x))');
      const [input] = s.evaluate('(list 42)');
      h.collect();
      const initial = s.describe().programs;
      const packet = s.call(old, input);
      h.collect();
      assert.deepEqual(packet.map(x => p.print(x)), ['(42)', '(:OLD (42))']);
      const current = s.call(echo, packet[1]);
      h.collect();
      assert.deepEqual(current.map(x => p.print(x)), ['(:NEW (:OLD (42)))', '(:OLD (42))']);
      assert.deepEqual(s.call(w.intern('NO-VALUES')), []);
      assert.equal(s.describe().programs, initial);
      s.platform().install(w.intern('PROBE'), 0, () => {
        assert.throws(() => s.call(echo, w.t), /already evaluating/);
        return [w.t];
      });
      assert.deepEqual(s.call(w.intern('PROBE')), [w.t]);
    });
  } finally { s.close(); }
  assert.throws(() => s.call(w.t), /session is closed/);
});

test('reframing does not bypass digest, entry, program and closure checks', () => {
  const bytes = savedSession('(defun answer () :present)');
  const wrong = bytes.slice();
  wrong[wrong.length-1] ^= 1;
  assert.throws(() => restore(wrong), /checksum/);
  assert.throws(() => restore(bytes, undefined, { maxBytes: bytes.length-1 }), /byte limit/);
  const delayed = onEntry({ compile() { throw Error('unexpected compile'); } })
    .when(() => { throw Error('unexpected entry'); });
  function altered(edit: (arena: unknown[][], body: unknown[][]) => void) {
    const [arena, body] = unframe(imageFormat, bytes) as [unknown[][],unknown[][]];
    edit(arena, body);
    return () => restore(frame(imageFormat, [arena, body]), s => s.use(delayed));
  }
  assert.throws(altered((_, body) => { body[4][2] = []; }), /incompatible built-in type hierarchy/);
  assert.throws(altered((_, body) => { body[1][0] = 'absent'; }), /different Lisp library/);
  assert.throws(altered((_, body) => { body[0] = ['COMMON-LISP-USER','NO-SUCH-ENTRY']; }),
    /missing image entry/);
  assert.throws(altered((arena) => {
    const closure = arena.find(([kind]) => kind === 'closure')!;
    closure[1] = arena.length;
  }), /invalid program closure/);
  assert.throws(altered((_, body) => {
    const pools = body[body.length-1];
    pools.push(pools[0]);
  }), /invalid literal pool/);
  assert.throws(altered((_, body) => { body[body.length-1] = []; }), /invalid program closure/);
});

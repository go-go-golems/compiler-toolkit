// One process per consumer. The same scenario runs first on the training VM.
// Keep the named control, old captures and freshly loaded source observable.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Heap, Session, World, native, onEntry, onInstall, printer } from '@go-go-golems/ctk-common-lisp';
import { feedback } from '@go-go-golems/ctk-common-lisp/node-feedback';
import { NativeHeap } from '@go-go-golems/ctk-common-lisp/node-heap';
import { nativeWindow, windowStore } from '@go-go-golems/ctk-run/window';

const [root, phase] = process.argv.slice(2);
const name = path => join(root,path);
const core = name('image'), record = name('record'), budget = name('capacity');
const files = ['labels.lisp','peer.lisp','driver.lisp'];
const page = 65536 / BigInt64Array.BYTES_PER_ELEMENT;
const bytesPerDigest = 32; // windowStore's SHA-256 envelope

function makeImage(ch) {
  const s = new Session();
  try {
    s.evaluate('(defparameter *row* (vector "a'+ch+'b"))', 'data.lisp');
    s.evaluate(`
      (defvar *replaced* 0)
      (defvar *cleaned* 0)
      (defparameter *visible* t)
      (defun unused (x) (list :unused x))
      (defun read-label (v i j) (schar (svref v i) j))
      (defun main-label () (read-label *row* 0 1))`, files[0]);
    s.evaluate(`
      (defun split-row (pair) (values (car pair) 20 30))
      (defun skip-row () (values))
      (defun reverse-pair (x) (cons nil x))
      (defun make-shift (k) (lambda (x) (+ k (car x))))
      (defparameter *kept* (make-shift 10))
      (defun get-head (x) (car x))`,files[1]);
    s.evaluate(`
      (defun relay-value (fn x) (funcall fn x))
      (defun relay-empty () (skip-row))
      (defun retain-pair (x)
        (let ((saved (cons x nil)))
          (values saved (reverse-pair x) *visible*)))
      (defun use-head (n x)
        (if (zerop n) (get-head x) (+ n (use-head (1- n) x))))`,files[2]);
    return s.image().entry('COMMON-LISP-USER','MAIN-LABEL').save();
  } finally { s.close(); }
}

// The first private CONS is reachable only through a waiting caller when
// the second allocation enters the collector. Both scanners share this hook.
const Base = phase==='evict' || phase==='rebuild' ? NativeHeap : Heap;
class CollectInChild extends Base {
  #token;
  #calls = 0;
  watch(token,run) {
    this.#token=token;
    this.#calls=0;
    try {
      const packet=run();
      assert.equal(this.#calls,2);
      return packet;
    } finally { this.#token=undefined; }
  }
  cons(a,b) {
    // Other allocations (including lazy image restoration) are unrelated
    // to these two exact calls. Only the child uses this token as its cdr.
    if (this.#token!==undefined && (a===this.#token || b===this.#token)) {
      this.#calls++;
      if (b===this.#token) {
        assert.equal(this.#calls,2);
        this.collect();
      }
    }
    return super.cons(a,b);
  }
}

function exercise(session,compiled) {
  const w = session.world, heap = w.heap;
  const show=printer(w);
  const answer = (packet,...expected) => assert.deepEqual(packet.map(x=>show.print(x)),expected);
  const run = (src,...expected) => answer(session.evaluate(src),...expected);
  const stats = () => session.describe().native;
  function change(before,key,want) {
    if (compiled) assert.equal(stats()[key]-before[key],want,key);
  }
  session.use(); // the driver and every new definition remain ordinary bytecode
  let before = stats();
  answer(session.start(),'#\\Z');
  if (compiled) assert(stats().fast-before.fast>=2);
  run('(setf (svref *row* 0) "a😀b") (read-label *row* 0 1)','#\\😀');
  heap.collect();
  run('(handler-case (read-label *row* 1 1) (error () :stopped))',':STOPPED');
  const cell = w.symbol(w.cl('SVREF')).function;
  const original = w.retain(cell.get());
  const replacement = w.retain(session.evaluate('(lambda (row i) (incf *replaced*) "new")')[0]);
  try {
    cell.set(replacement.get());
    heap.collect();
    answer(session.start(),'#\\e');
    run('*replaced*','1');
  } finally {
    cell.set(original.get());
    original.release();
    replacement.release();
  }
  answer(session.start(),'#\\😀');
  before=stats();
  run("(relay-value #'split-row '(10))",'10','20','30');
  run('(relay-empty)');
  run('(list (relay-empty))','(NIL)');
  change(before,'stackPeers',3);
  if (compiled) assert(stats().stackResumes>before.stackResumes);
  before=stats();
  run("(relay-value *kept* '(5))",'15');
  session.evaluate('(defun make-shift (k) (lambda (x) (+ 100 k (car x))))',files[1]);
  heap.collect();
  run("(relay-value (make-shift 10) '(5))",'115');
  run("(relay-value *kept* '(5))",'15');
  change(before,'stackRedirects',2);

  before=stats();
  const call = w.intern('RETAIN-PAIR');
  const state = w.symbol(w.intern('*VISIBLE*')).value;
  const token=w.retain(heap.cons(w.t,w.nil));
  heap.collect();
  const release = heap.roots(()=>{state.set(w.nil); return [];});
  try {
    const [saved,child,seen] = heap.watch(token.get(),()=>session.call(call,token.get()));
    assert.equal(seen,w.nil);
    assert.deepEqual([heap.get(saved,0),heap.get(saved,1),heap.get(child,0),heap.get(child,1)],
      [token.get(),w.nil,w.nil,token.get()]);
  } finally {
    release();
    token.release();
  }
  change(before,'stackPeers',1);
  change(before,'stackServices',2);
  if (compiled) assert(stats().stackScans>before.stackScans);
  heap.verify();

  before=stats();
  let visits=0;
  session.debug(stop=>{
    visits++;
    assert.equal(stop.describe().type,'TYPE-ERROR');
    const frames=stop.frames().describe();
    assert.equal(frames.filter(f=>f.name==='USE-HEAD').length,3);
    assert(frames.find(f=>f.name==='GET-HEAD')?.args.some(a=>a.name==='X' && a.value==='43'));
    const [packet] = stop.evaluate("(use-head 0 '(1))");
    heap.collect();
    heap.verify();
    stop.restarts().get('0').invoke(packet);
  });
  try {
    run(`(restart-case (unwind-protect (use-head 2 43) (incf *cleaned*))
             (accept (x) (values x *cleaned*)))`,'1','1');
  } finally {session.debug();}
  assert.equal(visits,1);
  change(before,'stackFaults',1);
  change(before,'stackPeers',2);
  run('*cleaned*','1');
  heap.collect();
  heap.verify();
  return stats();
}

function consume() {
  const bytes = readFileSync(core);
  const training = phase==='train';
  const image = feedback(bytes,training ? undefined : readFileSync(record));
  const before = image.describe();
  const heap = new CollectInChild({verify:true});
  const selected=[], offered=[];
  const admitted=image.programs();
  let store,capacity,collect=training;
  const session=image.restore(s=>{
    if (training) {
      s.use(onEntry(native(nativeWindow)).when(e=>{
        // A cold branch in the same file is deliberately outside training.
        if (files.includes(e.file) && e.id!==0 && collect) image.record(e);
        return false;
      }));
      return;
    }
    const disk=phase!=='size';
    if (disk) {
      capacity=Number(readFileSync(budget,'ascii'));
      store=windowStore(name('products'),phase==='rebuild'?'after':'before',capacity);
    }
    const backend=native(store ? store.link : nativeWindow).stack(page);
    const plan=onInstall(u=>{selected.push(u.program); return backend;})
      .when(u=>{
        if (files.includes(u.file)) offered.push(u.program);
        return u.program!==undefined && admitted.has(u.program);
      }).groupBy(u=>u.file);
    assert.deepEqual(plan.describe(),{filtered:true,grouped:true,dynamic:true});
    s.use(plan);
  },new World(heap));
  let counters;
  try {
    if (!training) {
      assert.deepEqual([...selected].sort(),admitted.map(p=>p.key).sort());
      assert(offered.length>selected.length);
      assert.equal(session.describe().native.linked,files.length);
      if (store) {
        const hit=phase==='hit' || phase==='evict';
        const info=store.describe();
        assert.equal(info.hits,hit ? files.length : 0);
        assert.equal(info.absent,hit ? 0 : files.length);
        assert.equal(info.published,info.absent);
        assert.equal(info.invalid+info.skipped,0);
        if (phase==='evict') assert.equal(store.evict(),capacity);
      }
    }
    counters=exercise(session,!training);
    collect=false;
    assert.equal(printer(session.world).print(session.evaluate('(unused 7)')[0]),'(:UNUSED 7)');
    assert.equal(session.describe().native.linked,counters.linked);
    if (training) {
      assert.equal(counters.linked,0);
      const saved = image.save();
      assert(image.describe().calls>0);
      writeFileSync(record,saved);
      assert.throws(()=>feedback(makeImage('Y'),saved),/different image/);
    } else {
      assert.deepEqual(image.describe(),before);
      assert.equal(counters.linked,files.length);
      if (phase==='size') writeFileSync(budget,String(counters.bytes+files.length*bytesPerDigest));
    }
  } finally {
    session.close();
    const end=session.describe().native;
    assert.equal(end.linked,end.released);
    assert.equal(end.liveBytes,0);
  }
  const {stackRuns,stackPeers,stackServices,stackFaults,stackResumes,stackScans,fast,misses} = counters;
  console.log('COMPOSED',JSON.stringify({phase,arch:process.arch,programs:image.describe().programs,
    hits:store?.describe().hits,selected:selected.length,offered:offered.length,capacity,
    stackRuns,stackPeers,stackServices,stackFaults,stackResumes,stackScans,fast,misses}));
}

if (phase==='produce') writeFileSync(core,makeImage('Z'));
else consume();

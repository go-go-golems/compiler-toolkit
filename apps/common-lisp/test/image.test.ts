import { definition, fields } from '../src/world/class-forms.ts';
import { classFields } from '../src/world/class-wire.ts';
import { Streams } from '../src/world/streams.ts';
import { Readtable } from '../src/world/readtable.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap, Session, World } from '../src/index.ts';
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
      m.installPool(pool, graph);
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

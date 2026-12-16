import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Heap, World } from '../src/index.ts';

test('bootstrap uses exact names, aliases and world-local identities', () => {
  const w = new World(), other = new World();
  const cl = w.package('CL'), view = w.packages();
  assert.equal(view.get('COMMON-LISP'), cl);
  assert.equal(w.package('CL-USER'), w.current);
  assert.equal(cl.describe().external.length, 978); // CTK-CL-007 SBCL inventory
  for (const name of ['&KEY', '/=', 'CAR', '1+', 'NIL', 'T']) {
    assert.equal(w.current.status(name), 'inherited');
    assert.equal(w.intern(name), w.cl(name));
  }
  assert.equal(w.cl('NIL'), w.nil);
  assert.equal(w.cl('T'), w.t);
  assert.notEqual(w.intern('nil'), w.nil);
  assert.notEqual(w.cl('CAR'), other.cl('CAR'));
  assert.throws(() => other.symbol(w.cl('CAR')), /unknown symbol/);
  assert.notEqual(w.uninterned('X'), w.uninterned('X'));
  assert.throws(() => w.makePackage('CL'), /duplicate/);
  const p = w.makePackage('SHOP', 'SH');
  assert.equal(view.get('SHOP'), p);
  assert.equal(w.package('SH'), p);
  assert.equal(view.has('SH'), false);
  assert.equal(view.describe().filter(x => x.name === 'SHOP').length, 1);
  const detached = p.describe();
  p.intern('RATE');
  assert.deepEqual(detached.present, []);
});

test('world descriptions count actual symbol records independently of the arena', () => {
  const world = new World();
  const before = world.describe();
  const name = world.uninterned('TEMP');
  assert.deepEqual(world.describe(), { ...before, symbols: before.symbols + 1, withoutHome: before.withoutHome + 1 });
  world.current.import(name);
  assert.deepEqual(world.describe(), { ...before, symbols: before.symbols + 1 });
});

test('late exports, shadow removal and direct use all check competing identities', () => {
  const w = new World(), a = w.makePackage('A'), b = w.makePackage('B');
  const x = a.intern('X'), y = b.intern('X'), client = w.makePackage('C').use(a).use(b);
  a.export(x);
  assert.equal(client.find('X'), x);
  assert.throws(() => b.export(y), /name conflict/);
  client.shadow('X');
  const own = client.intern('X');
  b.export(y);
  assert.throws(() => client.unintern(own), /conflict/);
  client.shadowingImport(x);
  assert.equal(w.symbol(own).home, undefined);
  assert.equal(client.status('X'), 'internal');
  assert.equal(client.find('X'), x);
  assert.equal(client.unuse(a).unintern(x), true);
  assert.equal(client.find('X'), y);
  assert.equal(w.symbol(x).home, a);
  assert.throws(() => client.use(a), /conflict/);
  assert.throws(() => client.import(x), /conflict/);
});

test('use is direct and reexport through several paths preserves one identity', () => {
  const w = new World(), a = w.makePackage('A'), b = w.makePackage('B').use(a);
  const c = w.makePackage('C').use(b), x = w.uninterned('X');
  a.import(x).export(x);
  assert.equal(w.symbol(x).home, a);
  assert.equal(c.find('X'), undefined);
  b.export(x);
  assert.equal(c.use(a).find('X'), x);
  assert.equal(c.unuse(a).find('X'), x);
  b.unexport(x);
  assert.equal(c.find('X'), undefined);
  a.unintern(x);
  assert.equal(w.symbol(x).home, undefined);
  assert.equal(b.find('X'), x);
});

test('NIL, T and keywords are self-valued, and unbound differs from bound NIL', () => {
  const w = new World(), keyword = w.keyword('lower');
  assert.equal(w.package('KEYWORD').status('lower'), 'external');
  for (const word of [w.nil, w.t, keyword]) {
    const cell = w.symbol(word).value;
    assert.equal(cell.get(), word);
    assert.throws(() => cell.set(w.nil), /constant/);
    assert.throws(() => cell.clear(), /constant/);
  }
  const s = w.symbol(w.intern('BOTH'));
  assert.equal(s.value.bound, false);
  assert.throws(() => s.value.get(), /unbound/);
  s.value.set(w.nil);
  const v = s.value.version;
  s.function.set(w.t);
  assert.equal(s.value.version, v);
  assert.equal(s.value.get(), w.nil);
  s.value.clear();
  assert.ok(s.value.version > v);
  assert.equal(s.function.get(), w.t);
});

test('independent global roots and retained old definitions survive collection until release', () => {
  const h = new Heap({ stress: true, verify: true }), w = new World(h);
  const symbol = w.symbol(w.intern('BOTH'));
  symbol.value.set(h.string('value'));
  symbol.function.set(h.allocate('closure', [0n, h.string('old')]));
  const old = w.retain(symbol.function.get());
  const weak = w.retain(h.allocate('weak', [old.get()]));
  symbol.function.set(h.allocate('closure', [2n, h.string('new')]));
  h.collect();
  assert.equal(h.text(h.get(old.get(), 1)), 'old');
  assert.equal(h.get(weak.get(), 0), old.get());
  old.release();
  h.collect();
  assert.equal(h.get(weak.get(), 0), w.nil);
  assert.equal(h.text(h.get(symbol.function.get(), 1)), 'new');
  assert.equal(h.text(symbol.value.get()), 'value');
  weak.release();
  symbol.function.clear();
  symbol.value.clear();
  h.collect();
  h.verify();
  assert.equal(h.describe().objects, 0);
});

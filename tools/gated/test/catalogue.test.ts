// catalogue.test.ts — the catalogue is tools/gate/suites.ts: every suite is a family, with the suite's cores, minutes,
// timeout, architectures, data and workspaces; items stay one per suite unless a lister gives them; the simulation
// reads the same catalogue.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SUITES } from '../../gate/suites.ts';
import { Catalogue, catalogue, familyName } from '../src/catalogue.ts';
import { CAT, CLUSTER, HOSTS } from '../sim/model.ts';

test('every suite of tools/gate has a family, and no two suites the same one', () => {
  const cat = catalogue();
  for (const s of SUITES) {
    const f = cat.ofSuite(s.name);
    assert.ok(f, `${s.name} has no family`);
    assert.equal(f.suite, s);
    assert.deepEqual([f.cores, f.minutes, f.timeoutMin, f.archs, f.workspaces, f.tiers], [s.jobs, s.minutes, s.timeout, s.arch, s.workspaces, s.tiers], s.name);
    for (const d of s.data ?? []) assert.ok(f.needs.includes(`data:${d}`), `${s.name} needs ${d}`);
    if (s.specData) assert.ok(f.needs.includes('data:spec'));
    assert.equal(cat.family(f.name, f.variant), f);
  }
  const keys = cat.families.filter(f => f.suite).map(f => `${f.name}#${f.variant}`);
  assert.equal(new Set(keys).size, SUITES.length);
});

test('families and variants: an engine of a corpus or a project is a variant; any other suite is its own family', () => {
  const by = (n: string) => familyName(SUITES.find(s => s.name === n)!);
  assert.deepEqual(by('corpus/torture/native'), { name: 'corpus/torture', variant: 'engine=native' });
  assert.deepEqual(by('realworld-rt/sqlite/interp'), { name: 'realworld-rt/sqlite', variant: 'engine=interp' });
  assert.deepEqual(by('libc-test/native'), { name: 'libc-test', variant: 'engine=native' });
  assert.deepEqual(by('spec/native'), { name: 'spec/native', variant: '' });
  assert.deepEqual(by('test/apps/c'), { name: 'test/apps/c', variant: '' });
  const cat = catalogue();
  // without a variant: the family's only one, or its native engine
  assert.equal(cat.family('corpus/torture').variant, 'engine=native');
  assert.equal(cat.family('corpus/torture', 'engine=interp').engine, 'interp');
  assert.throws(() => cat.family('corpus/nothing'), /no family/);
  // the slow engines run on request only, as select.ts has it
  assert.equal(cat.family('corpus/torture', 'engine=interp').onRequest, true);
  assert.equal(cat.family('spec/rv32-emu').onRequest, true);
  assert.equal(cat.family('spec/native').onRequest, false);
});

test('the proposed families are the four the design still wants, each saying where', () => {
  const proposed = catalogue().families.filter(f => f.proposed);
  assert.deepEqual(proposed.map(f => f.name).sort(), ['bench/timed', 'corpus/torture-build', 'csmith', 'p4/spec']);
  for (const f of proposed) assert.match(f.proposed!, /design §/);
  assert.ok(proposed.every(f => f.onRequest && !f.suite));
  assert.deepEqual(catalogue().family('bench/timed').needs, ['timing']);
});

test('items: one per suite, until a lister gives a suite its own; phase 3 plugs in without changing the shape', () => {
  const cat = catalogue();
  for (const f of cat.families.filter(x => x.suite)) assert.deepEqual([f.items, f.itemized], [[f.suite!.name], false]);
  const listed = new Catalogue({ listers: { 'spec/*': s => [`${s.name}:a.wast`, `${s.name}:b.wast`], 'corpus/torture': () => null } });
  assert.deepEqual(listed.family('spec/native').items, ['spec/native:a.wast', 'spec/native:b.wast']);
  assert.equal(listed.family('spec/native').itemized, true);
  // a lister that cannot list (its data is elsewhere) leaves the suite one item
  assert.deepEqual(listed.family('corpus/torture').items, ['corpus/torture/native']);
  assert.throws(() => new Catalogue({ listers: { bench: () => [] } }), /listed no items/);
  // a demand's estimate spreads the family's minutes over its items
  const d = listed.demand(listed.family('spec/native'), 'x64', { inputs: 'i' });
  assert.equal(Math.round(d.fixedMs + d.perItemMs * d.items.length), 0.6 * 60_000);
});

test("inputs: a family's workspaces and, transitively, what they depend on", () => {
  const cat = catalogue();
  const c = cat.closure(cat.family('test/apps/c'));
  for (const w of ['apps/c', 'apps/wasm', 'packages/mid', 'packages/backend', 'packages/toolkit']) assert.ok(c.includes(w), w);
  assert.ok(!c.includes('apps/query'));
  assert.deepEqual(cat.closure(cat.family('test/apps/query')), ['apps/query', 'packages/toolkit']);
  assert.ok(cat.closure(cat.family('test/tools/gated')).includes('tools/gate'));
});

test('the simulation reads the catalogue: its hosts have the data of every suite of their architecture', () => {
  assert.equal(CAT.families.length, catalogue().families.length);
  for (const f of CAT.families.filter(x => x.suite)) assert.ok(CAT.ofSuite(f.suite!.name));
  const has = (h: (typeof CLUSTER)[number], n: string) => (h.data ?? []).includes(n) || n in (h.exclusive ?? {});
  for (const f of CAT.families) for (const arch of f.archs) for (const n of f.needs) assert.ok(CLUSTER.some(h => h.arch === arch && has(h, n)), `${f.name} @${arch}: ${n}`);
  // the model's items: test files as the repository has them, the expected counts of suites with records
  assert.ok(CAT.family('test/apps/c').items.includes('test/native.test.ts'));
  assert.equal(CAT.family('bench').items.length, 13 * 13);
  assert.ok(HOSTS.vv.data.every(d => HOSTS.uu.data.includes(d)));
});

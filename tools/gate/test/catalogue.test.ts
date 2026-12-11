// catalogue.test.ts — the catalogue is the configuration's (.gate.d/): every suite is a family, with the suite's cores,
// minutes, timeout, architectures, data and workspaces; campaigns, timing families and proposals are families too;
// items stay one per suite unless a lister gives them; the simulation reads the same catalogue.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Catalogue, catalogueOf, familyName } from '../src/catalogue.ts';
import { catalogue, CONFIG, SUITES } from './repo.ts';
import { CAT, CLUSTER, CONFIG as SIM_CONFIG, HOSTS } from '../sim/model.ts';

test('every suite of the configuration has a family, and no two suites the same one', () => {
  const cat = catalogue();
  for (const s of SUITES) {
    const f = cat.ofSuite(s.name);
    assert.ok(f, `${s.name} has no family`);
    assert.equal(f.suite, s);
    assert.deepEqual([f.cores, f.minutes, f.timeoutMin, f.archs, f.workspaces, f.tiers], [s.jobs, s.minutes, s.timeout, s.arch, s.workspaces, s.tiers], s.name);
    for (const d of s.data ?? []) assert.ok(f.needs.includes(`data:${d}`), `${s.name} needs ${d}`);
    // a fetch is the job's to run, on any host: not a need (CTK-033 B1)
    for (const d of s.fetch ?? []) if (!s.data?.includes(d)) assert.ok(!f.needs.includes(`data:${d}`), `${s.name} fetches ${d}: no host need`);
    assert.equal(cat.run(f)?.suite, s);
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
  // the slow engines run on request only, as the configuration has it (g.onRequest)
  assert.equal(cat.family('corpus/torture', 'engine=interp').onRequest, true);
  assert.equal(cat.family('spec/rv32-emu').onRequest, true);
  assert.equal(cat.family('spec/native').onRequest, false);
});

test('families that are not suites: a campaign (Csmith), a timing family (the timed run), proposals the design wants', () => {
  const cat = catalogue();
  assert.deepEqual(cat.campaigns().map(f => f.name), ['csmith']);
  assert.deepEqual(cat.timings().map(f => f.name), ['bench/timed']);
  const proposed = cat.families.filter(f => f.proposed);
  assert.deepEqual(proposed.map(f => f.name).sort(), ['corpus/torture-build', 'p4/spec']);
  for (const f of proposed) assert.match(f.proposed!, /design §/);
  assert.ok(cat.families.filter(f => f.kind !== 'suite').every(f => f.onRequest && !f.suite));
  assert.deepEqual(cat.family('bench/timed').needs, ['timing']);
  assert.equal(cat.family('csmith').items.length, 2000);
  // each says which .gate.d/ file declared it
  assert.equal(cat.family('csmith').origin?.file, '50-campaigns.ts');
  assert.equal(cat.family('test/apps/c').origin?.file, '10-suites-packages.ts');
});

test('items: one per suite, until a lister gives a suite its own; phase 3 plugs in without changing the shape', () => {
  const cat = catalogue();
  for (const f of cat.families.filter(x => x.suite)) assert.deepEqual([f.items, f.itemized], [[f.suite!.name], false]);
  const listed = new Catalogue({ config: CONFIG, listers: { 'spec/*': s => [`${s.name}:a.wast`, `${s.name}:b.wast`], 'corpus/torture': () => null } });
  assert.deepEqual(listed.family('spec/native').items, ['spec/native:a.wast', 'spec/native:b.wast']);
  assert.equal(listed.family('spec/native').itemized, true);
  // a lister that cannot list (its data is elsewhere) leaves the suite one item
  assert.deepEqual(listed.family('corpus/torture').items, ['corpus/torture/native']);
  assert.throws(() => new Catalogue({ config: CONFIG, listers: { bench: () => [] } }), /listed no items/);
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
});

// the simulation's catalogue is the frozen configuration's (sim/config.json), not the live .gate.d/'s, so a branch that
// adds or removes a suite does not change it (PR #45 review)
test('the simulation reads its frozen catalogue: its hosts have the data of every suite of their architecture', () => {
  assert.equal(CAT.families.length, catalogueOf(SIM_CONFIG).families.length);
  for (const f of CAT.families.filter(x => x.suite)) assert.ok(CAT.ofSuite(f.suite!.name));
  const has = (h: (typeof CLUSTER)[number], n: string) => (h.data ?? []).includes(n) || n in (h.exclusive ?? {}) || (n === 'timing' && !!h.timing);
  for (const f of CAT.families) for (const arch of f.archs) for (const n of f.needs) assert.ok(CLUSTER.some(h => h.arch === arch && has(h, n)), `${f.name} @${arch}: ${n}`);
  // the model's items: test files as the repository has them, the expected counts of suites with records
  assert.ok(CAT.family('test/apps/c').items.includes('test/native.test.ts'));
  assert.equal(CAT.family('bench').items.length, 13 * 13);
  assert.ok(HOSTS.vv.data.every(d => HOSTS.uu.data.includes(d)));
});

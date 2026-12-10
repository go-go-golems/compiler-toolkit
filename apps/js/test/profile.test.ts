// Training-run profiles (CTK-JS-014, src/profile.ts; CTK-JS-012 design-doc/01 §4): the kinds of values, the function
// keys, what the ign interpreter records per slot (corpus/profiles.js), the training-size sensitivity of the series
// kernel, the format (reading, versions, merging, by seeded property tests) and tjs finding a profile's entries (what it
// speculates from them is guards.test.ts's). That recording changes nothing a program does is interp.test.ts's: every
// corpus program runs with a recorder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KINDS, MAX_POLYMORPHISM, PROFILE_FORMAT, ProfileError, adversarialProfile, capture, describeProfile, feedbackOf, functionKey, importProgram, kindOf, matchProfile, mergeProfiles, parseListing, readProfile, recordProfile, speculateWhole, translate, writeProfile } from '../src/index.ts';
import type { Kind, Profile, SlotFeedback } from '../src/index.ts';
import { NO_CAPTURE, fixture } from './corpus.ts';
import { rng } from './rng.ts';
import type { Rng } from './rng.ts';

const SEED = Number(process.env['CTK_JS_PROFILE_SEED'] ?? 20261209);
const quiet = (): object => Object.create(globalThis, { console: { value: { log() {} } } }) as object;

type IgnValue = { kind: string; attrs: Record<string, unknown>; loc?: { where: string; text: string } | null };
const translated = (listing: string, source?: string) => translate(importProgram(listing, source)).module;

test(`kinds: an int32 other than -0 is a Smi, any other number a HeapNumber (seed ${SEED})`, () => {
  const r = rng(SEED);
  const numbers = [0, -0, 1, -1, 2 ** 31 - 1, -(2 ** 31), 2 ** 31, -(2 ** 31) - 1, 0.5, NaN, Infinity, -Infinity, 2 ** 53];
  for (let i = 0; i < 2000; i++) numbers.push(r.int(2) ? (r.int(2 ** 32) - 2 ** 31) : (r.next() - 0.5) * 2 ** (r.int(70) - 10));
  for (const x of numbers) assert.equal(kindOf(x), Number.isInteger(x) && x >= -(2 ** 31) && x < 2 ** 31 && !Object.is(x, -0) ? 'smi' : 'heapnumber', `${x}`);
  assert.deepEqual(['s', 1n, Symbol('x'), undefined, null, true, {}, () => 0].map(kindOf), ['string', 'bigint', 'symbol', 'oddball', 'oddball', 'oddball', 'receiver', 'receiver']);
});

test('function keys: name#12 hex digits of the bytecode\'s SHA-256, unique in a program, the same from the listing', () => {
  for (const program of ['profiles.js', 'closures.js', 'construct.js']) {
    const p = importProgram(fixture(program).listing, fixture(program).source);
    const keys = [...p.functions.values()].map(f => f.key);
    assert.equal(new Set(keys).size, keys.length, program);
    const raws = new Map(parseListing(fixture(program).listing).functions.map(r => [r.address, r]));
    for (const f of p.functions.values()) {
      assert.match(f.key, /^[^#]*#[0-9a-f]{12}(\.\d+)?$/);
      const raw = raws.get(f.address)!;
      assert.equal(f.key.replace(/\.\d+$/, ''), functionKey(raw.name, raw.instrs.flatMap(i => i.bytes)));
    }
    // translate keeps the key on the IR function
    for (const fn of translated(fixture(program).listing, fixture(program).source).fns) assert.match(String(fn.meta.key), /#[0-9a-f]{12}/);
  }
});

/** a kernel of apps/js/bench at size n, captured in a directory of its own */
function kernel(name: string, n: number): { module: ReturnType<typeof translated>; stdout: string } {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-js-profile-'));
  try {
    const source = `const N = ${n};\n${readFileSync(new URL(`../bench/${name}.js`, import.meta.url), 'utf8')}`;
    writeFileSync(join(dir, `${name}.js`), source);
    const c = capture(join(dir, `${name}.js`));
    assert.equal(c.status, 0, c.stderr);
    return { module: translated(c.listing, source), stdout: c.stdout };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('function keys do not depend on the size a kernel is captured at; point\'s is trace-repl\'s', { skip: NO_CAPTURE }, () => {
  const a = kernel('mandel', 2).module;
  const b = kernel('mandel', 3).module;
  const keys = (m: typeof a) => new Map(m.fns.map(f => [f.name, String(f.meta.key)]));
  assert.equal(keys(a).get('point'), keys(b).get('point'));
  assert.equal(keys(a).get('run'), keys(b).get('run'));
  assert.notEqual(keys(a).get('main'), keys(b).get('main')); // `const N = …` is in the program's own function
  // the id trace-repl's v8 domain computes for the same function from V8's own records (its guide, pkg/doc/06)
  assert.equal(keys(a).get('point'), 'point#55160ecf8fad');
});

// ---------------------------------------------------------------- what is recorded (corpus/profiles.js)
const program = fixture('profiles.js');
const module = translated(program.listing, program.source);
let out = '';
const profile = recordProfile(module, { global: Object.create(globalThis, { console: { value: { log: (...a: unknown[]) => (out += `${a.join(' ')}\n`) } } }) });
const keyOf = (fn: string): string => String(module.fn(fn).meta.key);
/** the feedback of the n-th value of `fn` that `pick` selects */
function slot(fn: string, pick: (v: IgnValue) => boolean, nth = 0): SlotFeedback {
  const v = (module.fn(fn).values() as unknown as IgnValue[]).filter(pick)[nth];
  assert.ok(v, `${fn} has no such value`);
  const s = feedbackOf(profile.functions[keyOf(fn)], v);
  assert.ok(s, `${fn}: no feedback for ${v.kind}`);
  return s;
}
const op = (kind: string, key?: string) => (v: IgnValue) => v.kind === kind && (key === undefined || v.attrs['key'] === key);

test('profiles.js: recording prints what node printed, and the profile says the program\'s functions by key', () => {
  assert.equal(out, program.stdout);
  assert.equal(profile.format, PROFILE_FORMAT);
  assert.ok(profile.functions[keyOf('square')]);
  assert.deepEqual([profile.functions[keyOf('square')]!.invocations, profile.functions[keyOf('squares')]!.backedges], [15, 15]);
  assert.match(describeProfile(profile), /^square#[0-9a-f]{12}  invocations 15/m);
});

test('profiles.js: arithmetic kinds, and Smi inputs that overflowed (46341 squared; x / 2)', () => {
  assert.deepEqual(slot('square', op('mul')), { kind: 'binary', op: 'mul', count: 15, operands: ['smi'], results: ['smi', 'heapnumber'], overflow: true });
  assert.deepEqual(slot('half', op('div')).results, ['smi', 'heapnumber']);
  assert.equal(slot('half', op('div')).overflow, true);
  const lt = slot('squares', op('lt'));
  assert.deepEqual([lt.kind, lt.operands, lt.results], ['compare', ['smi'], undefined]);
  assert.deepEqual(slot('kind', op('typeof')).operands, ['smi', 'string', 'oddball', 'receiver']);
  assert.deepEqual(slot('truthy', op('to_boolean')).kind, 'test');
});

test('profiles.js: call targets by function key, closures one or many, megamorphic past four', () => {
  assert.deepEqual(slot('callTwo', op('call'), 0).targets, [{ fn: keyOf('one'), count: 3, closures: 'one' }]);
  assert.deepEqual(slot('callTwo', op('call'), 1).targets, [{ fn: keyOf('two'), count: 3, closures: 'one' }]);
  const mega = slot('callAll', op('call'));
  assert.deepEqual([mega.megamorphic, mega.targets, mega.count], [true, undefined, 5]);
  assert.ok(5 > MAX_POLYMORPHISM);
  const adder = module.fns.find(f => f.meta.name === '' && f.name !== 'main')!;
  const many = Object.values(profile.functions[keyOf('main')]!.slots).find(s => s.targets?.[0]?.fn === String(adder.meta.key))!;
  assert.deepEqual(many.targets, [{ fn: String(adder.meta.key), count: 4, closures: 'many' }]);
  assert.deepEqual(slot('code', op('call')).targets, [{ builtin: 'String.prototype.charCodeAt', count: 2 }]);
  assert.deepEqual(slot('main', op('construct')).targets, [{ fn: keyOf('Point'), count: 1, closures: 'one' }]);
});

test('profiles.js: property loads and stores: receivers as map paths, holders, constants', () => {
  const charCodeAt = slot('code', op('get_named', 'charCodeAt'));
  assert.deepEqual([charCodeAt.receivers, charCodeAt.holders, charCodeAt.constant], [[{ primitive: 'string', count: 2 }], ['String.prototype'], { builtin: 'String.prototype.charCodeAt' }]);
  assert.deepEqual(slot('code', op('get_named', 'length')).holders, ['own']);
  const sum = slot('Point.sum', op('get_named', 'x'));
  const map = profile.maps[sum.receivers![0]!.map!]!;
  assert.deepEqual(map, { root: `object:${keyOf('Point')}.prototype`, transitions: [['x', 0], ['y', 0]], elements: 'HOLEY_ELEMENTS' });
  // a store records the map before its transition
  const x = slot('Point', op('set_named', 'x'));
  const y = slot('Point', op('set_named', 'y'));
  assert.deepEqual([profile.maps[x.receivers![0]!.map!]!.transitions, profile.maps[y.receivers![0]!.map!]!.transitions], [[], [['x', 0]]]);
  const method = slot('main', op('get_named', 'sum'));
  assert.deepEqual([method.holders, method.constant], [[`${keyOf('Point')}.prototype`], { fn: keyOf('Point.sum') }]);
});

test('profiles.js: keyed loads: elements kinds, holes, indices past the end', () => {
  const at = slot('at', op('get_keyed'));
  assert.deepEqual([at.keys, at.hole, at.outOfBounds, at.results], [['smi'], true, true, ['smi', 'oddball']]);
  assert.deepEqual(at.receivers!.map(r => profile.maps[r.map!]!.elements).sort(), ['HOLEY_ELEMENTS', 'PACKED_ELEMENTS']);
});

test('series: a training run below 46341 records Smi products, one past it the overflow (the training-size sensitivity)', { skip: NO_CAPTURE }, () => {
  const muls = (n: number) => {
    const k = kernel('series', n);
    let printed = '';
    const p = recordProfile(k.module, { global: Object.create(globalThis, { console: { value: { log: (...a: unknown[]) => (printed += `${a.join(' ')}\n`) } } }) });
    assert.equal(printed, k.stdout);
    const run = k.module.fn('run');
    return (run.values() as unknown as IgnValue[]).filter(op('mul')).map(v => feedbackOf(p.functions[String(run.meta.key)], v)).filter((s): s is SlotFeedback => s !== undefined && s.count > 1);
  };
  const below = muls(46340);
  const past = muls(46341);
  assert.deepEqual(below.map(s => [s.results, s.overflow]), [[['smi'], undefined], [['smi'], undefined]]);
  assert.deepEqual(past.map(s => [s.results, s.overflow]), [[['smi'], undefined], [['smi', 'heapnumber'], true]]);
});

// ---------------------------------------------------------------- the format
test('reading: a profile reads back as written; another major version and a bad kind are refused', () => {
  assert.deepEqual(readProfile(writeProfile(profile)), profile);
  assert.throws(() => readProfile({ ...profile, format: 'ctk-js-profile/2' }), (e: unknown) => e instanceof ProfileError && /a ctk-js-profile\/2 profile: this compiler reads ctk-js-profile\/1/.test(e.message));
  assert.throws(() => readProfile('{"format": "llvm-profdata"}'), /not a ctk-js profile/);
  assert.throws(() => readProfile({ ...profile, functions: { 'f#000000000000': { invocations: 1, backedges: 0, slots: { 0: { kind: 'binary', op: 'add', count: 1, operands: ['double'] } } } } }), /operands must be a list of kinds/);
  // a field this version does not know is ignored
  assert.equal(readProfile({ ...profile, future: 1 }).format, PROFILE_FORMAT);
});

/** a random profile over a few functions, slots, targets and maps */
function randomProfile(r: Rng): Profile {
  const kinds = (): Kind[] => KINDS.filter(() => r.int(3) === 0);
  const maps = Object.fromEntries(Array.from({ length: 3 }, (_, i) => [`m${i + 1}`, { root: 'object:Object.prototype', transitions: [[`p${r.int(6)}`, 0]] as [string, number][], elements: 'HOLEY_ELEMENTS' }]));
  const functions: Profile['functions'] = {};
  for (const f of ['f#000000000001', 'g#000000000002', 'h#000000000003']) {
    if (r.int(4) === 0) continue;
    const slots: Record<string, SlotFeedback> = {};
    for (let s = 0; s < 4; s++) {
      if (r.int(3) === 0) continue;
      const count = 1 + r.int(9);
      if (s === 0) slots[s] = { kind: 'binary', op: 'add', count, operands: kinds(), results: kinds(), ...(r.int(2) ? { overflow: true as const } : {}) };
      else if (s === 1) slots[s] = r.int(5) ? { kind: 'call', op: 'call', count, targets: Array.from(new Set(Array.from({ length: 1 + r.int(4) }, () => r.int(7)))).map(t => ({ fn: `t${t}#00000000000${t}`, count: 1 + r.int(5), closures: r.int(3) ? ('one' as const) : ('many' as const) })) } : { kind: 'call', op: 'call', count, megamorphic: true };
      else if (s === 2) slots[s] = { kind: 'load', op: 'get_named', count, key: 'p', receivers: Array.from(new Set(Array.from({ length: 1 + r.int(2) }, () => 1 + r.int(3)))).map(m => ({ map: `m${m}`, count: 1 + r.int(5) })), holders: ['own'] };
      else slots[s] = { kind: 'compare', op: 'lt', count, operands: kinds() };
    }
    functions[f] = { invocations: r.int(100), backedges: r.int(1000), slots };
  }
  return { format: PROFILE_FORMAT, v8: '12.4.254.21', training: { recorder: 'test', runs: 1 }, functions, maps, bailouts: r.int(2) ? [{ site: 'f#000000000001@4', guard: 'overflow', count: 1 + r.int(3) }] : [] };
}
/** a profile with its maps written out in its slots and every list sorted: what merging must preserve */
function normal(p: Profile): unknown {
  const sorted = <T>(xs: T[] | undefined) => (xs ? xs.map(x => JSON.stringify(x)).sort() : undefined);
  return {
    runs: p.training.runs,
    functions: Object.fromEntries(Object.entries(p.functions).sort().map(([k, f]) => [k, { ...f, slots: Object.fromEntries(Object.entries(f.slots).sort().map(([n, s]) => [n, { ...s, targets: sorted(s.targets), receivers: sorted(s.receivers?.map(x => ({ ...x, map: p.maps[x.map!] }))) }])) }])),
    bailouts: sorted(p.bailouts),
  };
}

test(`merging: commutative and associative, counts summed, kinds united, megamorphic stays (seed ${SEED})`, () => {
  const r = rng(SEED);
  for (let i = 0; i < 300; i++) {
    const [a, b, c] = [randomProfile(r), randomProfile(r), randomProfile(r)];
    assert.deepEqual(normal(mergeProfiles(a, b)), normal(mergeProfiles(b, a)), `seed ${SEED}, round ${i}`);
    assert.deepEqual(normal(mergeProfiles(mergeProfiles(a, b), c)), normal(mergeProfiles(a, mergeProfiles(b, c))), `seed ${SEED}, round ${i}`);
    const ab = mergeProfiles(a, b);
    for (const [k, f] of Object.entries(ab.functions)) {
      assert.equal(f.invocations, (a.functions[k]?.invocations ?? 0) + (b.functions[k]?.invocations ?? 0));
      for (const [n, s] of Object.entries(f.slots)) {
        const [x, y] = [a.functions[k]?.slots[n], b.functions[k]?.slots[n]];
        assert.equal(s.count, (x?.count ?? 0) + (y?.count ?? 0));
        if (x?.megamorphic || y?.megamorphic) assert.equal(s.megamorphic, true);
        if (s.megamorphic) assert.equal(s.targets ?? s.receivers, undefined);
        else assert.ok((s.targets ?? s.receivers ?? []).length <= MAX_POLYMORPHISM);
        for (const kd of [...(x?.operands ?? []), ...(y?.operands ?? [])]) assert.ok(s.operands!.includes(kd));
      }
    }
    // a profile merged with itself: the same feedback, every count doubled
    const aa = mergeProfiles(a, a);
    assert.equal(aa.training.runs, 2);
    for (const [k, f] of Object.entries(aa.functions)) for (const [n, s] of Object.entries(f.slots)) assert.equal(s.count, 2 * a.functions[k]!.slots[n]!.count);
  }
  assert.throws(() => mergeProfiles(profile, { ...profile, v8: '11.3.244.8' }), /do not merge/);
});

// ---------------------------------------------------------------- tjs reads it, without acting on it yet
test('speculateWhole finds each function\'s entry by key; a stale entry goes unused, and its function compiles as without a profile', () => {
  const m = matchProfile(module, profile);
  assert.equal(m.of.get('square'), profile.functions[keyOf('square')]);
  assert.deepEqual([m.unprofiled, m.unused], [[], []]);
  // square's bytecode changed: its old entry matches nothing, and square compiles as never run
  const { [keyOf('square')]: old, ...rest } = profile.functions;
  const stale = { ...profile, functions: { ...rest, 'square#000000000000': old! } };
  const s = speculateWhole(module, { profile: stale });
  assert.deepEqual([s.profile!.unprofiled, s.profile!.unused], [['square'], ['square#000000000000']]);
  const fn = (w: ReturnType<typeof speculateWhole>, name: string) => String(w.tjs.fns.find(f => f.name === name));
  assert.equal(fn(s, 'square'), fn(speculateWhole(module), 'square'));
  // the rest of the profile is used: squares' remainder of Smis is guarded as an int32 (square's product, a double
  // either way, is not: an int32 pays only where a bitwise op, a remainder or a keyed access uses it, narrow.ts)
  assert.notEqual(fn(s, 'squares'), fn(speculateWhole(module), 'squares'));
  assert.match(fn(s, 'squares'), /bailout_state squares#/);
});

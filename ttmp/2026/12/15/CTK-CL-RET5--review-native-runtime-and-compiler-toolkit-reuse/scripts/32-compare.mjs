// The trial is a ticket-only alternative to homeWords. Compare using the
// actual objects kept by both compilers. No timings on the Gate test path.
import assert from 'node:assert/strict';
import { inputs } from './31-census.mjs';
const { trialHomes } = await import('@go-go-golems/ctk-mid');

function firstFree(groups) {
  const kept = new Map();
  for (const group of groups) {
    const site = { next: 0, taken: [] };
    for (const x of group) {
      const sites = kept.get(x);
      if (sites) sites.push(site);
      else kept.set(x, [site]);
    }
  }
  const home = new Map();
  for (const [x, sites] of kept) {
    let slot = 0;
    for (const site of sites) slot = Math.max(slot, site.next);
    while (sites.some(s => s.taken[slot])) slot++;
    home.set(x, slot);
    for (const site of sites) {
      site.taken[slot] = true;
      while (site.taken[site.next]) site.next++;
    }
  }
  return home;
}

function distinct(groups) {
  const home = new Map();
  for (const group of groups) for (const x of group) if (!home.has(x)) home.set(x, home.size);
  return home;
}
function ordinal(groups) {
  const home = new Map();
  for (const group of new Set(groups)) for (let i = 0; i < group.length; i++) home.set(group[i], i);
  return home;
}

function evaluate(work, tables) {
  let checksum = 0;
  for (const groups of tables) checksum += work(groups).size;
  return checksum;
}

const lispDepth = Math.max(...inputs.lisp.flatMap(groups => groups.map(g => g.length)));
const growing = n => [Array.from({ length: n }, (_, i) => Array.from({ length: i+1 }, (_, j) => j))];
// A sequential LET* has growing active prefixes. Quadruple depth twice to
// distinguish quadratic input growth from cubic repeated pair enumeration.
const cases = {
  ...inputs, ['prefix-' + lispDepth]: growing(lispDepth),
  ['prefix-' + 4*lispDepth]: growing(4*lispDepth), ['prefix-' + 16*lispDepth]: growing(16*lispDepth),
};

for (const [name, tables] of Object.entries(cases)) {
  const scheme = name === 'scheme';
  const compact = fn => scheme ? fn : groups => fn(new Set(groups));
  const strategies = { distinct, original: compact(groups => trialHomes([...groups])), cursor: compact(firstFree) };
  if (!scheme) strategies.ordinal = ordinal;
  let checksum = 0;
  for (const groups of tables) {
    const assignment = strategies.original(groups);
    assert.deepEqual([...strategies.cursor(groups)], [...assignment]);
    if (!scheme) assert.deepEqual([...ordinal(groups)], [...assignment]);
    checksum += assignment.size;
  }
  const order = Object.keys(strategies);
  console.log(JSON.stringify({ name, tables: tables.length, checksum, order }));
  if (process.argv[2] !== '--timing') continue;
  const rounds = new Map();
  function run(method, count) {
    const f = strategies[method];
    let answer = 0;
    const start = process.hrtime.bigint();
    for (let i = 0; i < count; i++) answer += evaluate(f, tables);
    const us = Number(process.hrtime.bigint() - start)/1000;
    assert.equal(answer, checksum * count);
    return us;
  }
  for (const method of order) {
    let count = 1;
    // Mirror CL-016. Allow a 1 ms interruption to contribute at most 1%
    // of the calibration interval. Rotate every method into every position.
    while (run(method, count) < 1000 * 100) count *= 2;
    rounds.set(method, count);
  }
  for (let r = 0; r < order.length; r++) {
    for (const method of [...order.slice(r), ...order.slice(0, r)]) {
      const count = rounds.get(method), us = run(method, count);
      console.log(JSON.stringify({ name, revision: process.argv[3], method, r, count, us, perCorpusUs: us/count }));
    }
  }
}

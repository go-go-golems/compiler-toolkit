// The passes only `speed` uses (src/passes/speed.ts): each alone on r0 keeps the tree invariants, agrees with r0 in
// the evaluator and with its own image; each changes something; and the shapes each pass is for are rewritten.
import { tk } from '@go-go-golems/compiler-toolkit';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { compile, compileSource } from '../src/project.ts';
import { readProject } from '../src/read-project.ts';
import { lower } from '../src/backend/index.ts';
import { imageAgrees, programAgrees } from '../src/check.ts';
import { checkTrees } from '../src/passes/pass.ts';
import { SPEED_PASSES } from '../src/passes/speed.ts';
import type { TypedModule } from '../src/ir.ts';

const corpus = fileURLToPath(new URL('../corpus/', import.meta.url));
const PROJECTS = [
  'calls',
  'call-chain',
  'across-calls',
  'branches',
  'early-exit',
  'bounds-lab',
  'bounds-offset',
  'bounds-param',
  'bounds-two',
  'licm-nested',
  'licm-traps',
  'nested-loops',
  'f32-dsp',
  'strings',
  'lz-roundtrip', // guards fires on it at r0 (a check its dominating branches decide)
];
// shapes the corpus has only after other passes: a record-result callee, a void callee, the identities' trees,
// divisions guarded non-negative, a loop whose header is only its test, an && join
const SHAPES = `
value record Pair { lo: i32; hi: i32; }
function split(x: i32): Pair { return Pair(x & 255, x >> 8); }
function joinSplit(x: i32): i32 { const p = split(x); return p.lo * 1000 + p.hi; }
function twice(x: i32): i32 { return split(x).lo + split(x + 1).hi; }
function align8(x: i32): i32 { return (x >> 3) << 3; }
function low(x: i32): bool { return (x & 15) < 8; }
function quad(x: i32): i32 { return (x << 1) << 1; }
function half(x: i32): i32 { if (x < 0) { return 0; } return x / 8 + x % 16; }
function both(a: i32, b: i32): i32 { if (a > 0 && b > 0) { return 1; } return 2; }
function count(n: i32): i32 { let s = 0; let i = 0; while (i < n) { s = s + i; i = i + 1; } return s; }
`;
const pass = (name: string) => {
  const p = SPEED_PASSES.find(q => q.name === name);
  assert.ok(p, `no pass ${name}`);
  return p;
};
const sound = (label: string, r0: TypedModule, after: TypedModule) => {
  assert.deepEqual(checkTrees(after), [], `${label}: trees`);
  const p = programAgrees(r0, after, { count: 12 });
  assert.deepEqual(p.failures, [], `${label}: evaluator`);
  const q = imageAgrees(after, lower(after).image, { count: 12 });
  assert.deepEqual(q.failures, [], `${label}: image`);
};

test('the seven passes are registered under their workbench names', () => {
  assert.deepEqual(SPEED_PASSES.map(p => p.name).sort(), ['copies', 'guards', 'identities', 'inline', 'rotate', 'subst-mem', 'thread']);
});

test('each pass alone on r0: trees kept, agrees with r0 and with its image; each changes a project', () => {
  const inputs: [string, TypedModule][] = PROJECTS.map(n => [n, compile(readProject(corpus + n))]);
  inputs.push(['shapes', compileSource(SHAPES)]);
  const changed = new Map<string, string[]>();
  for (const [name, r0] of inputs)
    for (const p of SPEED_PASSES) {
      const m = r0.clone() as TypedModule;
      if (tk.changes(p, m)) changed.set(p.name, [...(changed.get(p.name) ?? []), name]);
      sound(`${name} ${p.name}`, r0, m);
    }
  for (const p of SPEED_PASSES) assert.ok(changed.get(p.name)?.length, `${p.name} changed nothing`);
  // the corpus projects alone exercise every pass but identities, whose trees appear only after guards
  for (const p of SPEED_PASSES)
    if (p.name !== 'identities') assert.ok(changed.get(p.name)!.some(n => n !== 'shapes'), `${p.name} changed no corpus project`);
});

test('inline: a record-result callee, its leaves read from new locals; one level per application', () => {
  const r0 = compileSource(SHAPES);
  const m = r0.clone() as TypedModule;
  assert.ok(tk.changes(pass('inline'), m));
  for (const f of ['joinSplit', 'twice']) {
    const kinds = m.fn(f).values().map(v => v.kind);
    assert.ok(!kinds.includes('call') && !kinds.includes('result'), `${f}: ${m.fn(f)}`);
  }
  sound('shapes inline', r0, m);
});

test('guards, identities, thread, rotate: the shapes they are for', () => {
  const r0 = compileSource(SHAPES);
  const g = r0.clone() as TypedModule;
  assert.ok(tk.changes(pass('guards'), g));
  const half = g.fn('half').values().map(v => v.kind);
  assert.ok(half.includes('shr') && half.includes('and') && !half.includes('div') && !half.includes('rem'), String(g.fn('half')));
  const i = r0.clone() as TypedModule;
  assert.ok(tk.changes(pass('identities'), i));
  assert.deepEqual(i.fn('align8').values().map(v => v.kind), ['get', 'const', 'and', 'ret']);
  assert.deepEqual(i.fn('quad').values().map(v => v.kind), ['get', 'const', 'shl', 'ret']);
  assert.ok(i.fn('low').values().some(v => v.kind === 'eqz'));
  for (const name of ['thread', 'rotate']) {
    const m = r0.clone() as TypedModule;
    assert.ok(tk.changes(pass(name), m), `${name} changed nothing`);
    sound(`shapes ${name}`, r0, m);
  }
});

test('the passes in the order speed runs them (O2 passes left out) agree with r0', () => {
  const order = ['inline', 'inline', 'thread', 'copies', 'thread', 'guards', 'subst-mem', 'subst-mem', 'subst-mem', 'identities', 'rotate'];
  for (const name of ['calls', 'bounds-two', 'nested-loops', 'f32-dsp']) {
    const r0 = compile(readProject(corpus + name));
    const m = r0.clone() as TypedModule;
    for (const p of order) tk.changes(pass(p), m);
    sound(`${name} in order`, r0, m);
  }
});

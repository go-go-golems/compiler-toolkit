// linear.test.ts — the toolkit's queries that a pass asks per value, per block or per edge answer without walking the
// function (CTK-JS-016 design-doc/01 §6.1): use lists with O(1) removal (T4: `uses` in no particular order since 0.3.0),
// predecessors kept as edges are made and unmade (T1; since 0.3.0 in the order the edges were made, and cfgRevision
// moves only when the control flow does),
// dominators with children lists and an O(1) dominates (T2), the loop nest from the headers (T3), addBlock's names (T6).
// Each is checked against the plain definition it replaces, on hand-made and on random functions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';

const H = () =>
  tk
    .ir('h')
    .use(tk.frag.edges, tk.frag.ssa)
    .op('const', { attrs: { k: 'int' }, eval: (_, { k }) => k })
    .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
    .op('sum', { args: '*', eval: xs => xs.reduce((a: number, b: number) => (a + b) | 0, 0) });

/** every use list agrees with the arguments: each argument slot of each value is one entry of its argument's uses */
function usesAgree(f: Fn<any>): void {
  const want = new Map<AnyValue, string[]>();
  const all = [...f.params, ...f.values()] as AnyValue[];
  for (const v of all)
    v.args.forEach((a: AnyValue, i: number) => {
      if (!want.has(a)) want.set(a, []);
      want.get(a)!.push(`${v.ref}#${i}`);
    });
  for (const v of all) {
    const got = v.uses.map((u: AnyValue, k: number) => `${u.ref}#${v._useSlot[k]}`).sort();
    assert.deepEqual(got, (want.get(v) ?? []).sort(), `uses of ${v.ref}`);
    v.args.forEach((a: AnyValue, i: number) => assert.equal(a.uses[v._useAt[i]], v, `${v.ref}'s use of ${a.ref} is where it says`));
  }
}

let seed = 20261210;
const rnd = (k: number) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % k);

test('use lists: removal in any order keeps every use, twice for a value used twice, and each knows its place (T4)', () => {
  const mod = H().module();
  const f = mod.fn('f', ['x', 'y'], (b, x, y) => {
    const out = b.block('out');
    const k = b.const(1);
    const s = b.sum(x, x, y, k, x);
    const t = b.add(s, x);
    b.br(x, out.to(t, x, x), out.to(k, y, x));
    b.at(out);
    const [p, q, r] = b.params(out, 3);
    b.ret(b.sum(p, q, r));
  });
  usesAgree(f);
  const x = f.params[0]!;
  // x is used by sum three times, by add, by the branch (its condition and three edge arguments)
  assert.equal(x.uses.length, 8);
  const s = f.values('sum')[0]!;
  s.setArg(0, f.values('const')[0]!);
  s.setArg(4, f.params[1]!);
  usesAgree(f);
  assert.throws(() => s.swapArgs(), /swapArgs: %\d+ \(sum\) has 5 args, not 2/);
  const add = f.values('add')[0]!;
  add.swapArgs();
  assert.deepEqual(add.args.map(a => a.ref), ['%x', `%${s.id}`]);
  usesAgree(f);
  // an edge with another number of arguments moves the slots after it
  const br = f.entry.terminator! as AnyValue;
  br.setEdge(0, f.block('out').to(x, x, f.params[1]!));
  usesAgree(f);
  br.setEdge(1, f.block('out').to(x, x, x));
  usesAgree(f);
  // replacing x everywhere, then erasing what used it
  const k2 = f.builder(f.entry.values()[0]!).const(2);
  x.replaceUses(k2);
  assert.equal(x.uses.length, 0);
  usesAgree(f);
  assert.equal(mod.run('f', [5, 7]), 2 + 2 + 7); // x is 2 everywhere: the branch takes edge 0, (x, x, y)
  // a clone's use lists agree too
  usesAgree(mod.clone().fn('f'));
});

test('use lists: random edits, erasures and replacements against the plain definition (T4)', () => {
  for (let round = 0; round < 20; round++) {
    const mod = H().module();
    const f = mod.fn('f', ['a', 'b'], (b, a, c) => {
      const vs: any[] = [a, c];
      for (let i = 0; i < 60; i++) {
        const n = 1 + rnd(4);
        vs.push(rnd(3) === 0 ? b.const(i) : b.sum(...Array.from({ length: n }, () => vs[rnd(vs.length)]!)));
      }
      b.ret(b.sum(...vs.slice(-5)));
    });
    for (let step = 0; step < 80; step++) {
      const vs = f.values().filter(v => !v.op.terminator) as any[];
      const v = vs[rnd(vs.length)]!;
      const before = (f.values() as any[]).filter(u => f.values().indexOf(u) < f.values().indexOf(v));
      const r = rnd(4);
      if (r === 0 && v.args.length) v.setArg(rnd(v.args.length), [...f.params, ...before][rnd(f.params.length + before.length)]!);
      else if (r === 1 && before.length) v.replaceUses(before[rnd(before.length)]!);
      else if (r === 2 && !v.uses.length) v.erase();
      else if (r === 3 && v.args.length === 2) v.swapArgs();
      usesAgree(f);
    }
  }
});

test('predecessors: each once, kept as edges are made and unmade, against the filter over the blocks (T1)', () => {
  const mod = H().module();
  const f = mod.fn('f', ['x'], (b, x) => {
    const a = b.block('a'),
      c = b.block('c'),
      d = b.block('d');
    b.br(x, a.to(), c.to());
    b.at(a);
    b.br(x, d.to(), d.to());
    b.at(c);
    b.jump(d.to());
    b.at(d);
    b.ret(x);
  });
  const names = (bs: Block<any>[]) => bs.map(b => b.name).sort();
  const plain = (b: Block<any>) => names(f.blocks.filter(p => p.succs.includes(b)));
  const agree = () => {
    for (const g of [f, mod.clone().fn('f')]) for (const b of g.blocks) assert.deepEqual(names(b.preds), names(g.blocks.filter(p => p.succs.includes(b))), b.name);
  };
  const d = f.block('d');
  assert.deepEqual(names(d.preds), ['a', 'c']);
  const preds = d.preds;
  preds.push(f.entry);
  assert.deepEqual(names(d.preds), ['a', 'c'], 'a copy');
  // an operand of a terminator, or an edge set to the target it had, is no change of the control flow
  const cfg = f.cfgRevision;
  const k = f.builder(f.block('a').terminator!).const(0);
  f.block('a').terminator!.setArg(0, k);
  (f.block('c').terminator! as AnyValue).setEdge(0, d.to());
  assert.equal(f.cfgRevision, cfg);
  // a new target is; a's other edge still reaches d
  (f.block('a').terminator! as AnyValue).setEdge(1, f.block('c').to());
  assert.ok(f.cfgRevision > cfg);
  assert.deepEqual(names(d.preds), ['a', 'c']);
  assert.deepEqual(names(f.block('c').preds), ['a', 'entry']);
  agree();
  (f.block('a').terminator! as AnyValue).setEdge(0, f.block('c').to());
  assert.deepEqual(names(d.preds), ['c']);
  agree();
  const e = f.addBlock('e');
  f.builder(e).jump(d.to());
  assert.deepEqual(names(d.preds), ['c', 'e']);
  // a terminator erased, made again, moved to another block, replaced
  f.block('a').terminator!.erase();
  f.builder(f.block('a')).jump(d.to());
  agree();
  const t = e.terminator!;
  t.erase();
  f.builder(e).ret(f.params[0]!);
  agree();
  e.remove();
  agree();
  for (const b of f.blocks) assert.deepEqual(names(b.preds), plain(b), b.name);
});

test('predecessors: random edits of the control flow against the filter over the blocks (T1)', () => {
  for (let round = 0; round < 30; round++) {
    const f = randomFn(3 + rnd(20));
    for (let step = 0; step < 30; step++) {
      const bs = f.blocks;
      const b = bs[rnd(bs.length)]!;
      const t = b.terminator as AnyValue | null;
      if (t && t.kind !== 'ret' && rnd(2)) t.setEdge(rnd(t.targets!.length), bs[rnd(bs.length)]!.to());
      else if (t) {
        t.erase();
        const bb = f.builder(b);
        if (rnd(2)) bb.jump(bs[rnd(bs.length)]!.to());
        else bb.br(f.params[0]!, bs[rnd(bs.length)]!.to(), bs[rnd(bs.length)]!.to());
      }
      for (const x of f.blocks) assert.deepEqual(x.preds.map(p => p.name).sort(), f.blocks.filter(p => p.succs.includes(x)).map(p => p.name).sort());
    }
  }
});

/** a random function of n blocks: each block jumps, branches or returns */
function randomFn(n: number) {
  const mod = H().module();
  return mod.fn('r', ['x'], (b, x) => {
    const bs = [b.fn.entry, ...Array.from({ length: n - 1 }, (_, i) => b.block(`b${i + 1}`))];
    bs.forEach((blk, i) => {
      b.at(blk);
      const r = rnd(10);
      if (r < 2 && i > 0) b.ret(x);
      else if (r < 5) b.jump(bs[rnd(n)]!.to());
      else b.br(x, bs[rnd(n)]!.to(), bs[rnd(n)]!.to());
    });
  });
}

test('dominators: dominates and children against the walk up the tree, on random graphs (T2)', () => {
  for (let round = 0; round < 40; round++) {
    const f = randomFn(3 + rnd(40));
    const dom = tk.std.dominators(f);
    const walk = (a: Block<any>, b: Block<any>) => {
      for (let x: Block<any> | undefined = b; x !== undefined; ) {
        if (x === a) return true;
        const p: Block<any> | undefined = dom.idom.get(x);
        if (p === x) return false;
        x = p;
      }
      return false;
    };
    for (const a of f.blocks) {
      assert.deepEqual(dom.children(a).map(b => b.name).sort(), [...dom.idom].filter(([c, p]) => p === a && c !== a).map(([c]) => c.name).sort());
      for (const b of f.blocks) assert.equal(dom.dominates(a, b), walk(a, b), `${a.name} dominates ${b.name}`);
    }
  }
});

test('dominators: the immediate dominators of the dataflow definition (Dom(n) = {n} ∪ ⋂ Dom(preds)), on random graphs', () => {
  for (let round = 0; round < 40; round++) {
    const f = randomFn(3 + rnd(40));
    const { rpo } = tk.std.depthFirst(f);
    const reach = new Set(rpo);
    const all = new Set(rpo);
    const D = new Map<any, Set<any>>(rpo.map(b => [b, b === f.entry ? new Set([b]) : new Set(all)]));
    for (let changed = true; changed; ) {
      changed = false;
      for (const b of rpo) {
        if (b === f.entry) continue;
        const sets = b.preds.filter(p => reach.has(p)).map(p => D.get(p)!);
        const meet = sets.length ? [...sets[0]!].filter(y => sets.every(d => d.has(y))) : [];
        const nx = new Set([...meet, b]);
        if (nx.size !== D.get(b)!.size) changed = true;
        D.set(b, nx);
      }
    }
    const dom = tk.std.dominators(f);
    for (const b of rpo) {
      // the immediate dominator: the strict dominator that every other strict dominator dominates
      const strict = [...D.get(b)!].filter(x => x !== b);
      const want = b === f.entry ? b : strict.find(x => strict.every(y => D.get(x)!.has(y)))!;
      assert.equal(dom.idom.get(b), want, `idom of ${b.name}`);
    }
    assert.equal(dom.idom.size, rpo.length, 'only the reachable blocks');
  }
});

test('loops: depths, of and depthOf against the definitions by containment, on random graphs (T3)', () => {
  for (let round = 0; round < 40; round++) {
    const f = randomFn(3 + rnd(40));
    const lp = tk.std.loops(f);
    for (const l of lp.all)
      assert.equal(l.depth, lp.all.filter(o => o.body.length > l.body.length && l.body.every(b => o.body.includes(b))).length + 1, `depth of ${l.header.name}`);
    for (const b of f.blocks) {
      assert.equal(lp.of(b), lp.all.find(l => l.body.includes(b)) ?? null);
      assert.equal(lp.depthOf(b), lp.all.filter(l => l.body.includes(b)).length);
    }
  }
});

test("addBlock: a name not yet taken, renames and removed blocks counted (T6)", () => {
  const mod = H().module();
  const f = mod.fn('f', ['x'], (b, x) => b.ret(x));
  assert.equal(f.addBlock('a').name, 'a');
  assert.equal(f.addBlock('a').name, "a'");
  const c = f.addBlock('c');
  c.name = 'z';
  assert.equal(f.addBlock('c').name, 'c');
  assert.equal(f.addBlock('z').name, "z'");
  f.removeBlocks([f.block("a'")]);
  assert.equal(f.addBlock("a'").name, "a'");
  assert.equal(mod.clone().fn('f').addBlock('a').name, "a''");
});

test('positions in a block: inserts before, erasures and moves in any order keep the order a list would (T5)', () => {
  for (let round = 0; round < 10; round++) {
    const mod = H().module();
    const f = mod.fn('f', ['x'], (b, x) => {
      const out = b.block('out');
      for (let i = 0; i < 50; i++) b.const(i);
      b.jump(out.to());
      b.at(out);
      b.ret(x);
    });
    const blk = f.entry;
    const out = f.block('out');
    const shadow: AnyValue[] = [...(blk.values() as AnyValue[])];
    for (let step = 0; step < 300; step++) {
      const r = rnd(4);
      const vs = shadow.filter(v => !v.op.terminator);
      if (r === 0 || vs.length < 5) {
        // a sequential walk: insert before each of a run of values
        const k = rnd(shadow.length);
        for (let i = 0; i < 5; i++) {
          // each insert moves the walk's next value one place on
          const at = shadow[Math.min(shadow.length - 1, k + 2 * i)]!;
          const v = f.builder(at).const(1000 + step) as AnyValue;
          shadow.splice(shadow.indexOf(at), 0, v);
        }
      } else if (r === 1) {
        const v = vs[rnd(vs.length)]!;
        if (v.uses.length) continue;
        v.erase();
        shadow.splice(shadow.indexOf(v), 1);
      } else if (r === 2) {
        const v = vs[rnd(vs.length)]!;
        const at = shadow[rnd(shadow.length)]!;
        if (at === v) continue;
        shadow.splice(shadow.indexOf(v), 1);
        v.moveTo(blk, { before: at });
        shadow.splice(shadow.indexOf(at), 0, v);
      } else {
        // to another block and back, before its terminator
        const v = vs[rnd(vs.length)]!;
        v.moveTo(out);
        v.moveTo(blk);
        shadow.splice(shadow.indexOf(v), 1);
        shadow.splice(shadow.length - 1, 0, v);
      }
      assert.deepEqual((blk.values() as AnyValue[]).map(v => v.id), shadow.map(v => v.id));
    }
  }
});

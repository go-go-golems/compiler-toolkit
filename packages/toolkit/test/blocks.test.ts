// blocks.test.ts — building into an existing function (fn.builder) and removing blocks (fn.removeBlocks).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';

const H = () =>
  tk
    .ir('h')
    .use(tk.frag.edges)
    .op('const', { attrs: { k: 'int' }, eval: (_, { k }) => k })
    .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 });

test('a builder on an existing function, and blocks removed with what is in them', () => {
  const mod = H().module();
  const f = mod.fn('f', ['x'], (b, x) => {
    const yes = b.block('yes'),
      no = b.block('no'),
      out = b.block('out');
    b.br(x, yes.to(), no.to());
    b.at(yes);
    b.jump(out.to(b.const(1)));
    b.at(no);
    b.jump(out.to(b.const(2)));
    b.at(out);
    const [r] = b.params(out, 1);
    b.ret(b.add(r, x));
  });
  assert.equal(mod.run('f', [1]), 2);

  // the branch on x becomes a jump to yes: built at the end of the entry once its terminator is gone
  const t = f.entry.terminator!;
  t.erase();
  f.builder(f.entry).jump(f.block('yes').to());
  // and a value just before another one
  const ret = f.block('out').terminator!;
  const k = f.builder(ret).const(10);
  ret.setArg(0, f.builder(ret).add(ret.args[0], k));
  assert.equal(mod.run('f', [1]), 12);

  // no is unreachable; out still receives from it, so out's parameter keeps a use there until no goes
  assert.throws(() => f.removeBlocks([f.entry]), /removeBlocks: entry is the entry of f/);
  assert.throws(() => f.block('yes').remove(), /removeBlocks: entry still branches to yes/);
  const before = f.cfgRevision;
  f.block('no').remove();
  assert.ok(f.cfgRevision > before);
  assert.deepEqual(
    f.blocks.map(b => b.name),
    ['entry', 'yes', 'out'],
  );
  assert.equal(mod.run('f', [0]), 11); // entry jumps to yes whatever x is: 1 + 0 + 10
  assert.equal(f.values('const').length, 2); // const 2 went with its block

  // a value used outside the blocks removed stops the removal, and nothing changes
  const g = mod.fn('g', ['x'], (b, x) => {
    const a = b.block('a'),
      c = b.block('c');
    b.jump(a.to());
    b.at(a);
    const one = b.const(1);
    b.jump(c.to());
    b.at(c);
    b.ret(b.add(one, x));
  });
  g.entry.terminator!.erase();
  g.builder().jump(g.block('c').to());
  assert.throws(
    () => g.block('a').remove(),
    /eraseAll: %\d+ \(const\) is used by %\d+ \(add\), which is not erased with it/,
  );
  assert.equal(g.blocks.length, 3);
});

test('blocks added at a place; a block before the entry is the new entry', () => {
  const mod = H().module();
  const f = mod.fn('f', ['x'], (b, x) => {
    const out = b.block('out');
    b.jump(out.to());
    b.at(out);
    b.ret(x);
  });
  const mid = f.addBlock('mid', { after: f.entry });
  f.builder(mid).jump(f.block('out').to());
  const pre = f.addBlock('pre', { before: f.entry });
  assert.equal(f.entry, pre);
  f.builder(pre).jump(f.block('entry').to());
  assert.deepEqual(
    f.blocks.map(b => b.name),
    ['pre', 'entry', 'mid', 'out'],
  );
  assert.equal(mod.run('f', [7]), 7);
  // @ts-expect-error a block's name is not a block: the types refuse it, and so does the run time
  assert.throws(() => f.addBlock('z', { after: 'out' }), /addBlock: the string 'out' is not a block of f/);
});

test('moveTo a place: before a value of another block, or within the same block', () => {
  const mod = H().module();
  const f = mod.fn('f', ['x'], (b, x) => {
    const out = b.block('out');
    const one = b.const(1);
    const two = b.const(2);
    const s = b.add(x, one);
    const t = b.add(s, two);
    b.jump(out.to());
    b.at(out);
    b.ret(t);
  });
  const [one, two, s, t] = f.entry.values();
  const out = f.block('out');
  t.moveTo(out, { before: out.terminator! });
  s.moveTo(out, { before: t });
  assert.deepEqual(
    out.values().map(v => v.kind),
    ['add', 'add', 'ret'],
  );
  two.moveTo(f.entry, { before: one });
  assert.deepEqual(
    f.entry.values().map(v => v.attrs.k ?? v.kind),
    [2, 1, 'jump'],
  );
  assert.equal(mod.run('f', [7]), 10);
  assert.throws(() => one.moveTo(out, { before: two }), /moveTo: .* is not a value of block out/);
});

test('setAttr changes an attribute, checked; orderBlocks reorders the blocks, the entry first', () => {
  const mod = H().module();
  const f = mod.fn('f', ['x'], (b, x) => {
    const a = b.block('a');
    const c = b.block('c');
    b.jump(a.to());
    b.at(a);
    b.jump(c.to());
    b.at(c);
    b.ret(b.add(x, b.const(1)));
  });
  const k = f.values().find(v => v.kind === 'const')!;
  k.setAttr('k', 41);
  assert.equal(mod.run('f', [1]), 42);
  assert.match(k.history().join(' / '), /attr k set/);
  assert.throws(() => k.setAttr('kk', 1), /const has no attr 'kk'/);
  assert.throws(() => k.setAttr('k', 'one'), /const\.k is/);
  const [entry, a, c] = f.blocks;
  f.orderBlocks([entry, c, a]);
  assert.deepEqual(
    f.blocks.map(b => b.name),
    ['entry', 'c', 'a'],
  );
  assert.equal(mod.run('f', [1]), 42);
  assert.throws(() => f.orderBlocks([c, entry, a]), /the entry entry must stay first/);
  assert.throws(() => f.orderBlocks([entry, c]), /not an order of the blocks of f/);
});

test('sealed variables preserve both edges, forward eliminated parameters and restore the cursor', () => {
  const mod = H().module();
  const f = mod.fn('twice', ['x'], (b, x) => {
    const ssa = tk.std.ssaBuilder(b, {
      parameter: (w, block) => w.params(block, 1)[0],
      initial: w => w.const(2),
    });
    const join = ssa.adopt(b.block('join'));
    ssa.writeVar(0, b.entry, x);
    b.br(x, join.to(), join.to());
    ssa.edgesOut();
    b.at(join);
    const arg = ssa.readVar(0, join);
    const sum = b.add(arg, arg);
    b.ret(sum);
    assert.equal(join.params.length, 1);
    ssa.seal(join);
    assert.equal(ssa.resolve(arg), x);
    assert.equal(join.params.length, 0);
    assert.deepEqual(b.entry.terminator!.edges.map(e => e.args.length), [0, 0]);
    b.before(sum);
    const z = ssa.readVar(1, join);
    const shifted = b.add(z, x);
    assert.ok(join.values().indexOf(shifted) < join.values().indexOf(sum));
    sum.setArg(0, shifted);
  });
  assert.equal(f.blocks.length, 2);
  assert.equal(mod.run('twice', [4]), 10);
  assert.equal(mod.run('twice', [0]), 2);
});

test('edge operands, argument definitions, instructions and unreachable blocks have different live sets', () => {
  const m = H().module();
  const f = m.fn('branch', ['x', 'y'], (b, x, y) => {
    const join = b.block('join');
    const dead = b.block('dead');
    const sum = b.add(x, y);
    b.br(x, join.to(sum), join.to(y));
    const [z] = b.params(join, 1);
    b.at(join).ret(b.add(z, x));
    b.at(dead).ret(y);
  });
  const [entry, join, dead] = f.blocks;
  const [x, y] = f.params;
  const [sum] = entry.values();
  const live = tk.std.liveness(f);
  assert.deepEqual(live.liveIn(join), [x]);
  assert.deepEqual(new Set(live.before(join, 0)), new Set([x, join.params[0]]));
  assert.deepEqual(new Set(live.before(entry, 1)), new Set([sum, y, x]));
  const sites = new Set([sum, dead.terminator!]);
  assert.deepEqual(new Set(live.across(sites).get(sum)), new Set([x, y]));
  assert.equal(live.across(sites).has(dead.terminator!), false);
  assert.deepEqual(live.liveIn(dead), []);
  const all = tk.std.liveness(f, { coverage: 'all' });
  assert.deepEqual(all.liveIn(dead), [y]);
  assert.deepEqual(all.across(sites).get(dead.terminator!), []);
  const policy = tk.std.liveness(f, {
    tracked: v => v !== y,
    uses: v => v === sum ? [x] : v.args,
  });
  assert.deepEqual(policy.liveIn(entry), [x]);
});

test('a later iteration keeps a value live across a loop body', () => {
  const m = H().module();
  const f = m.fn('loop', ['x'], (b, x) => {
    const head = b.block('head');
    const done = b.block('done');
    b.jump(head.to(x));
    const [n] = b.params(head, 1);
    b.at(head);
    const next = b.add(n, b.const(-1));
    b.br(next, head.to(next), done.to());
    b.at(done).ret(x);
  });
  const live = tk.std.liveness(f);
  const head = f.blocks[1];
  assert.deepEqual(live.liveIn(head), [f.params[0]]);
  assert.ok(live.iterations > f.blocks.length);
});

test('SSA repair terminates on a disconnected cycle and a self edge without definitions', () => {
  const f = H().module().fn('unreachable', [], b => {
    const left = b.block('left'), right = b.block('right'), self = b.block('self');
    b.ret(b.const(7));
    b.at(left).jump(right.to());
    b.at(right).jump(left.to());
    b.at(self).jump(self.to());
  });
  const ssa = tk.std.ssaBuilder(f.builder(f.entry), {
    parameter: (b, block) => b.params(block, 1)[0],
    initial: b => b.const(0),
  }).adoptExisting();
  const initial = ssa.readVar(0, f.entry);
  for (const block of f.blocks) assert.equal(ssa.readVar(0, block), initial);
});

test('sealing an outer merge revisits a dependent parameter made nontrivial by a pending input', () => {
  const mod = H().module();
  mod.fn('cascade', ['x'], (b, x) => {
    const s = tk.std.ssaBuilder(b, {
      parameter: (w, block) => w.params(block, 1)[0],
      initial: () => x,
    });
    const left = s.adopt(b.block('left')), join = s.adopt(b.block('join'));
    s.writeVar(0, b.entry, x);
    b.br(x, left.to(), join.to());
    s.edgesOut();
    b.at(left);
    const p = s.readVar(0, left);
    b.jump(join.to());
    s.edgesOut();
    b.at(join);
    s.seal(join);
    const q = s.readVar(0, join);
    b.ret(q);
    assert.equal(join.params.length, 1);
    s.seal(left);
    assert.equal(s.resolve(p), x);
    assert.equal(s.resolve(q), x);
    assert.equal(join.params.length, 0);
  });
  assert.equal(mod.run('cascade', [3]), 3);
});

test('reading from the loop latch first finds the header definition on the back edge', () => {
  const f = H().module().fn('loop', ['x'], (b, x) => {
    const head = b.block('head'), body = b.block('body'), latch = b.block('latch'), exit = b.block('exit');
    b.jump(head.to());
    b.at(head).br(x, body.to(), exit.to());
    b.at(body).jump(latch.to());
    b.at(latch).jump(head.to());
    b.at(exit).ret(x);
  });
  const ssa = tk.std.ssaBuilder(f.builder(f.entry), {
    parameter: (b, block) => b.params(block, 1)[0],
    initial: b => b.const(0),
  }).adoptExisting();
  const [, head, body, latch] = f.blocks;
  ssa.writeVar(0, f.entry, f.params[0]);
  assert.equal(ssa.readVar(0, latch) === f.params[0], true);
  assert.equal(ssa.readVar(0, body) === f.params[0], true);
  assert.equal(head.params.length, 0);
});

test('operand edits invalidate value analyses and edge redirection also invalidates reachability', () => {
  const m = H().module();
  const f = m.fn('f', ['x'], (b, x) => {
    const yes = b.block('yes'), no = b.block('no');
    const one = b.const(1);
    b.br(x, yes.to(), no.to());
    b.at(yes).ret(one);
    b.at(no).ret(b.const(0));
  });
  let all = 0, cfg = 0;
  const operand = tk.analysis('operand', fn => { all++; return fn.entry.terminator!.arg(0).kind; });
  const reachable = tk.analysis('reachable', fn => { cfg++; return tk.std.depthFirst(fn).rpo.length; }, { on: 'cfg' });
  const term = f.entry.terminator!, one = f.values('const')[0]!;
  assert.equal(f.get(operand), "param");
  assert.equal(f.get(reachable), 3);
  term.setArg(0, one);
  assert.equal(f.get(operand), "const");
  assert.equal(f.get(reachable), 3);
  assert.deepEqual([all, cfg], [2, 1]);
  assert.equal(m.run('f', [0]), 1);
  term.setEdge(0, f.block('no').to());
  assert.equal(f.get(operand), "const");
  assert.equal(f.get(reachable), 2);
  assert.deepEqual([all, cfg], [3, 2]);
  assert.equal(m.run('f', [0]), 0);
});

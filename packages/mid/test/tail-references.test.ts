import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tk } from '@go-go-golems/compiler-toolkit';
import { addFunctionImport, GlobalEscapes, inlineCalls, mid, midProblems, readMid, removeDeadFunctions, verifyMid, writeMid, type ModuleMeta } from '@go-go-golems/ctk-mid';

// A dead sibling precedes a function reachable only by a direct tail edge.
// This makes losing the target and retaining a stale index distinguishable.
function chain() {
  const p = mid.program();
  const dead = p.declare('dead', [], []);
  const leaf = p.declare('leaf', ['i32'], ['i32']);
  const enter = p.declare('enter', ['i32'], ['i32']);
  p.define(dead, b => b.ret());
  p.define(leaf, (b, x) => b.ret(b['i32.add'](x, b['i32.const'](1))));
  p.define(enter, (b, x) => { b['tail.call'](x, { func: leaf }); b.ret(x); });
  p.exportFunction('run', enter);
  return p.finish();
}

test('a tail-only function stays reachable and its index follows removal and serialization', () => {
  const { module, ir } = chain();
  assert.equal(removeDeadFunctions(module, ir), 1);
  const back = readMid(writeMid(module, ir));
  for (const p of [{ module, ir }, back]) {
    p.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
    assert.deepEqual(p.ir.meta.fnNames, ['leaf', 'enter']);
    assert.equal(p.ir.fn('enter').values('tail.call')[0].attrs.func, 0);
    assert.equal(p.module.exports[0].index, 1);
  }
});

test('adding a profiling import preserves a direct tail target and its export', () => {
  const { module, ir } = chain();
  const index = addFunctionImport(module, ir, { module: 'host', name: 'clock', type: { params: [], results: ['f64'] } }, 'clock');
  assert.equal(index, 0);
  assert.equal(ir.fn('enter').values('tail.call')[0].attrs.func, 2);
  assert.equal(module.exports[0].index, 3);
  ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  assert.equal(removeDeadFunctions(module, ir), 1);
  assert.deepEqual(ir.meta.fnNames, ['clock', 'leaf', 'enter']);
  assert.equal(ir.fn('enter').values('tail.call')[0].attrs.func, 1);
});

for (const indirect of [false, true]) {
  const name = indirect ? 'indirect' : 'direct';
  test(name + ' tail transfer propagates callee memory effects through an ordinary caller', () => {
    const p = mid.program({ mems: [{ limits: { min: 1 } }] });
    const copy = p.declare('copy', [], []);
    const pass = p.declare('pass', [], []);
    const enter = p.declare('enter', [], []);
    p.define(copy, b => {
      const source = b['global.addr']({ sym: 'source', addr: 0, size: 4 });
      const dest = b['global.addr']({ sym: 'dest', addr: 4, size: 4 });
      const access = { align: 2, offset: 0 };
      b['i32.store'](dest, b['i32.load'](source, access), access);
      b.ret();
    });
    p.define(pass, b => {
      if (indirect) b['tail.call_indirect'](b['i32.const'](p.tableIndex('copy')), { sig: p.typeIndex([], []), table: 0 });
      else b['tail.call']({ func: copy });
      b.ret();
    });
    p.define(enter, b => { b.call({ func: pass, ty: '' }); b.ret(); });
    const { ir } = p.finish();
    ir.apply(verifyMid);
    const effects = new GlobalEscapes(ir.fns, new Set(), ir.meta as ModuleMeta, [copy]);
    const edge = ir.fn('pass').values(indirect ? 'tail.call_indirect' : 'tail.call')[0];
    for (const id of [pass, enter]) {
      assert.deepEqual(effects.mods.get(id), new Set(['dest']));
      assert.deepEqual(effects.refs.get(id), new Set(['source']));
    }
    assert.deepEqual(effects.access(edge).mods, new Set(['dest']));
    assert.deepEqual(effects.reach(edge, effects.refs), new Set(['source']));
    if (indirect) assert.equal(new GlobalEscapes(ir.fns, new Set()).mods.get(enter), null);
  });

  test(name + ' tail transfer verifies argument and result agreement with the enclosing function', () => {
    const p = mid.program();
    const target = p.declare('target', ['i32'], ['i32']);
    const bad = p.declare('bad', ['i64'], ['i64']);
    p.define(target, (b, x) => b.ret(x));
    p.define(bad, (b, x) => {
      if (indirect) b['tail.call_indirect'](x, b['i32.const'](p.tableIndex('target')), { sig: p.typeIndex(['i32'], ['i32']), table: 0 });
      else b['tail.call'](x, { func: target });
      b.ret(x);
    });
    const { ir } = p.finish();
    const problems = midProblems(ir.fn('bad')).join('\n');
    assert.match(problems, /argument 0 is i64, the callee takes i32/);
    assert.match(problems, /results \[i64\], the callee returns \[i32\]/);
  });
}

test('a mixed tail and ordinary recursion cycle is visible to the inliner', () => {
  const p = mid.program();
  const left = p.declare('left', [], []);
  const right = p.declare('right', [], []);
  const entry = p.declare('entry', [], []);
  p.define(left, b => { b.call({ func: right, ty: '' }); b.ret(); });
  p.define(right, b => { b['tail.call']({ func: left }); b.ret(); });
  p.define(entry, b => { b.call({ func: left, ty: '' }); b.ret(); });
  const { ir } = p.finish();
  assert.equal(inlineCalls(ir).calls, 0);
  assert.equal(ir.fn('right').values('tail.call').length, 1);
});

test('an instruction producing a function reference is a reachability edge distinct from a table slot', () => {
  const p = mid.program();
  const unused = p.declare('unused', [], []);
  const keep = p.declare('keep', [], []);
  const ref = p.declare('ref', [], ['funcref']);
  p.define(unused, b => b.ret());
  p.define(keep, b => b.ret());
  p.define(ref, b => b.ret(b['ref.func']({ func: keep })));
  p.exportFunction('ref', ref);
  const { ir, module } = p.finish();
  ir.apply(verifyMid);
  assert.equal(removeDeadFunctions(module, ir), 1);
  assert.equal(ir.fn('ref').values('ref.func')[0].attrs.func, 0);
  addFunctionImport(module, ir, { module: 'host', name: 'hook', type: { params: [], results: [] } }, 'hook');
  assert.equal(ir.fn('ref').values('ref.func')[0].attrs.func, 1);
  ir.apply(verifyMid);
});

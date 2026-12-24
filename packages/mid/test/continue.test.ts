// continueAt, appendFunction and removeUnusedImports: the operations that take a finished program apart to continue it
// from the middle (opt/continue.ts). The property: wherever a run enters a block, the rest of the run computed by the
// continuation from the values live there is the run's own result.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block } from '@go-go-golems/compiler-toolkit';
import { MidControl, SsaBuilder, appendFunction, continueAt, mid, readMid, remade, removeUnusedImports, verifyMid, writeMid } from '@go-go-golems/ctk-mid';
import type { MidProgram, ModuleMeta } from '@go-go-golems/ctk-mid';

type V = AnyValue;

/** runs a function on the interpreter; imports answer through `host` */
function run(p: MidProgram, name: string, args: unknown[], host: (name: string, args: unknown[]) => unknown[] = () => []) {
  const meta = p.ir.meta as ModuleMeta;
  const ctx = { fuel: 1e6, call: (f: number, a: unknown[]): unknown => f < meta.imports ? host(meta.fnNames[f], a) : p.ir.run(meta.fnNames[f], a, ctx) };
  return p.ir.run(name, args, ctx);
}
const valid = (p: MidProgram) => p.ir.apply(tk.seq(tk.std.verifySSA, verifyMid));

/** a seeded source of small numbers */
function rng(seed: number) {
  let s = seed | 1;
  return (n: number) => {
    s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d);
    s ^= s >>> 12;
    return (s >>> 1) % n;
  };
}

/** f(a, b) over four variables: assignments, branches, counted loops and early returns */
function random(seed: number): MidProgram {
  const r = rng(seed * 7919);
  const m = mid.program();
  const f = m.declare('f', ['i32', 'i32'], ['i32']);
  m.define(f, (b, x, y) => {
    const s = new SsaBuilder(b, ['i32', 'i32', 'i32', 'i32']);
    const get = (k: number) => s.readVar(k, b.current as Block<any>) as V;
    const set = (k: number, v: V) => s.writeVar(k, b.current as Block<any>, v);
    [x, y, b['i32.const'](3), b['i32.const'](5)].forEach((v, k) => set(k, v));
    const term = () => r(4) ? get(r(4)) : b['i32.const'](r(9) - 4);
    const part = (depth: number): void => {
      for (let n = 1 + r(3); n--;) {
        const kind = depth ? r(6) : 0;
        if (kind < 3) set(r(4), r(4) ? b[['i32.add', 'i32.sub', 'i32.xor', 'i32.mul'][r(4)]](term(), term()) : b['i32.const'](r(9)));
        else if (kind < 5) {
          const yes = s.newBlock('yes'), no = s.newBlock('no'), end = s.newBlock('end');
          b.br(b['i32.lt_s'](term(), term()), yes.to(), no.to());
          s.edgesOut();
          for (const side of [yes, no]) {
            s.seal(side);
            b.at(side);
            part(depth - 1);
            if (side === no && !r(5)) b.ret(term());
            else {
              b.jump(end.to());
              s.edgesOut();
            }
          }
          s.seal(end);
          b.at(end);
        } else {
          const head = s.newBlock('head', ['i32']), go = s.newBlock('go'), out = s.newBlock('out');
          b.jump(head.to(b['i32.const'](0)));
          s.edgesOut();
          b.at(head);
          const i = head.params[0] as V;
          b.br(b['i32.lt_s'](i, b['i32.const'](1 + r(4))), go.to(), out.to());
          s.edgesOut();
          s.seal(go);
          b.at(go);
          set(r(4), b['i32.add'](term(), i));
          part(depth - 1);
          b.jump(head.to(b['i32.add'](i, b['i32.const'](1))));
          s.edgesOut();
          s.seal(head);
          s.seal(out);
          b.at(out);
        }
      }
    };
    part(3);
    b.ret(b['i32.add'](b['i32.mul'](get(0), b['i32.const'](31)), b['i32.xor'](get(1), b['i32.sub'](get(2), get(3)))));
  });
  return m.finish();
}

test('the rest of a run from any block it enters is the continuation of the values live there', () => {
  let visits = 0, loops = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const p = random(seed);
    valid(p);
    const { module, ir } = p;
    const f = ir.fn('f');
    const live = tk.std.liveness(f, { coverage: 'all' });
    const blocks = [...f.blocks] as Block<any>[];
    const keeps = blocks.map(b => live.liveIn(b).filter(v => !(b.params as V[]).includes(v) && !remade(v)));
    const before = String(f);
    blocks.forEach((b, i) => continueAt(module, ir, b, keeps[i], `rest${i}`));
    assert.equal(String(f), before, 'the original does not change');
    valid(p);
    // the values at every entry of every block, from the interpreter's trace of the original
    for (const args of [[1, 2], [-7, 100]]) {
      const entered: [number, unknown[]][] = [];
      const want = trace(f, blocks, keeps, args, entered);
      assert.deepEqual(run(p, 'f', args), want);
      for (const [i, values] of entered.slice(0, 80)) {
        assert.deepEqual(run(p, `rest${i}`, values), want, `seed ${seed}, f(${args}), from ${blocks[i].name}(${values})`);
        visits++;
        if (entered.filter(e => e[0] === i).length > 1) loops++;
      }
    }
  }
  assert.ok(visits > 1000 && loops > 300, `${visits} entries, ${loops} of them into blocks a loop enters again`);
});

/** evaluates f block by block, recording at each block entry the values kept for it and its parameters */
function trace(f: any, blocks: Block<any>[], keeps: V[][], args: unknown[], entered: [number, unknown[]][]): unknown[] {
  const env = new Map<V, unknown>(f.params.map((p: V, i: number) => [p, args[i]]));
  let block = f.entry as Block<any>, passed: unknown[] = [];
  for (;;) {
    (block.params as V[]).forEach((p, i) => env.set(p, passed[i]));
    const i = blocks.indexOf(block);
    entered.push([i, [...keeps[i].map(v => env.get(v)), ...passed]]);
    for (const v of block.values() as V[]) {
      if (v.kind === 'arg') continue;
      const operands = (v.args as V[]).map(a => env.get(a));
      if (v.kind === 'ret') return operands;
      if (v.op.terminator) {
        const edge = v.kind === 'jump' || operands[0] ? v.edges[0] : v.edges[1];
        passed = edge.args.map((a: V) => env.get(a));
        block = edge.block;
        break;
      }
      env.set(v, v.spec.eval!(operands, v.attrs, {}));
    }
  }
}

test('a value that is needed and not kept is an error that names it', () => {
  const p = random(1);
  const f = p.ir.fn('f');
  const b = (f.blocks as Block<any>[]).find(x => tk.std.liveness(f, { coverage: 'all' }).liveIn(x).some(v => v.kind === 'param'))!;
  assert.throws(() => continueAt(p.module, p.ir, b, [], 'rest'), /continueAt: f needs %\d+ \(\S+\) after \S+, and it is not kept/);
});

test('appended functions keep every index, and imports nothing names go', () => {
  const m = mid.program();
  const used = m.importFunction('host', 'used', ['i32'], ['i32']), unused = m.importFunction('host', 'unused', [], []);
  const f = m.declare('f', ['i32'], ['i32']);
  m.define(f, (b, x) => b.ret(b.call(x, { func: used, ty: 'i32' })));
  m.exportFunction('f', f);
  const p = m.finish();
  const g = appendFunction(p.module, p.ir, 'g', { params: ['i32'], results: ['i32', 'i64'] }, (b: AnyBuilder, x: V) => {
    const c = new MidControl(b);
    c.ret(b.call(x, { func: f, ty: 'i32' }), b['i64.extend_i32_s'](x));
  });
  assert.equal(g, 3);
  assert.equal(p.ir.fn('f').meta.index, f);
  assert.throws(() => appendFunction(p.module, p.ir, 'g', { params: [], results: [] }, b => b.ret()), /g exists already/);
  assert.equal(unused, 1);
  assert.equal(removeUnusedImports(p.module, p.ir), 1);
  assert.equal(removeUnusedImports(p.module, p.ir), 0);
  for (const q of [p, { ...readMid(writeMid(p.module, p.ir)), features: p.features }]) {
    valid(q);
    assert.deepEqual((q.ir.meta as ModuleMeta).fnNames, ['used', 'f', 'g']);
    assert.deepEqual(q.module.imports.map(i => i.name), ['used']);
    assert.equal(q.module.exports[0].index, 1);
    assert.equal(q.module.funcs.length, q.module.codes.length);
    assert.deepEqual(run(q, 'g', [4], (_, [x]) => [(x as number) * 10]), [40, 4n]);
  }
});

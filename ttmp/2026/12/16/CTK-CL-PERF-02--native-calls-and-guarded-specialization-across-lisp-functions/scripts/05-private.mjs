// Compare two lowerings of exactly the same guarded Lisp loop. Native calls
// are allowed only in the existing isolated Mid host, never a trusted window.
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, verifyMid } from '@go-go-golems/ctk-mid';
import { compileMid } from '@go-go-golems/ctk-backend';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { Native, Session } from '@go-go-golems/ctk-common-lisp';
import { emitFunction } from '../../../../../../apps/common-lisp/src/world/native-mid.ts';
import { emitKernel } from '../../../../../../apps/common-lisp/src/world/kernel.ts';

function lower(sites, world, loops, direct, sitesPerCaller) {
  const width = Math.max(...sites.functions.map(fn => fn.layout.words));
  const pages = Math.ceil(width * 8 / 65536);
  const p = mid.program({ mems: [{ limits: { min: pages, max: pages } }] });
  const { helpers } = loops.get(1);
  assert.equal(helpers.size, 1);
  const [{ proof }] = helpers.values();
  assert.equal(proof.arity, 2);
  if (direct) {
    const leaf = p.declare('leaf', ['i64','i64'], ['i64']);
    p.define(leaf, (b, x, y) => b.ret(emitKernel(b, proof, [x,y])));
  }
  const emit = direct ? (b, k, args) => {
    assert.equal(k, proof);
    return b.call(...args, { func:p.index('leaf'), ty:'i64' });
  } : emitKernel;
  for (const fn of sites.functions) {
    const name = 'fn' + fn.id, id = p.declare(name, [], []);
    p.define(id, b => emitFunction(b, sites.program, fn, world, { loop: loops.get(fn.id), emit }));
    p.exportFunction(name, id);
  }

  // The private child owns the memory. Transfer only the frame prefix by
  // its checked index. No dynamic loads enter the in-process window.
  const get = p.declare('get', ['i32'], ['i64']), put = p.declare('put', ['i32','i64'], []);
  p.define(get, (b, i) => b.ret(b['i64.load'](i, {align:3, offset:0})));
  p.define(put, (b, i, v) => { b['i64.store'](i, v, {align:3, offset:0}); b.ret(); });
  p.exportFunction('get', get);
  p.exportFunction('put', put);
  const program = p.finish();
  program.ir.apply(tk.std.verifySSA).apply(verifyMid);
  const plan = mid.standard.derive('hold leaf placement fixed');
  plan.steps().get('module/inline').disable();
  plan.run(program.ir);
  program.ir.apply(tk.std.verifySSA).apply(verifyMid);
  const calls = program.ir.fns.flatMap(fn => fn.values().filter(v => v.kind === 'call'));
  assert.equal(calls.length, direct ? sitesPerCaller : 0);
  const target = process.arch === 'x64' ? 'x64' : 'a64';
  const { asm, stats } = compileMid(program.module, program.ir.clone(), {target, verify:true, vectorize:false});
  const lines = asm.split('\n').filter(s => /^  [a-z]/.test(s));
  const branches = lines.filter(s => /^  (callq?|bl)\s/.test(s));
  console.log('CODE', JSON.stringify({target, direct, sitesPerCaller, midCalls:calls.length,
    instructions:lines.length, branches, functions:stats.map(({name,values,slots}) => ({name,values,slots}))}));
  return program;
}

function link(program, widths) {
  const owner = nativeInstance(program);
  return {
    bytes:0, // No artifact byte claim for the isolated child.
    invoke(id, data) {
      for (let i=0; i<widths[id]; i++)
        owner.invoke('put', [8*i,data[i]], {params:['i32','i64'], results:[]});
      owner.invoke('fn'+id, [], {params:[], results:[]});
      for (let i=0; i<widths[id]; i++)
        [data[i]] = owner.invoke('get', [8*i], {params:['i32'], results:['i64']});
    },
    close: () => owner.close(),
  };
}

// One measured workload site, then the smallest example sharing a leaf
// across two sites and the next doubling to test code growth.
for (const count of [1,2,4]) for (const direct of [false,true]) {
  // The main graph has exactly one exported window per Lisp function.
  // Only the isolated linker needs get, put, and the optional private leaf.
  let verified;
  class Candidate extends Native {
    extend(g, world, linkage) {
      const graph = super.extend(g,world,linkage);
      verified = graph.get('verified');
      return graph;
    }
  }
  const s = new Session();
  try {
    s.evaluate('(defun affine-norm (x y) (+ (* x x) (* y y)))');
    const body = Array.from({length:count}, (_, j) =>
      `(incf s (affine-norm (+ i ${j}) (- n i)))`).join('\n');
    const source = `(defun batch (n)
      (let ((s 0)) (dotimes (i n s) ${body})))`;
    s.use(new Candidate((_, widths) =>
      link(lower(verified.sites, s.world, verified.loops, direct, count), widths))).evaluate(source);
    s.use();
    function check(n, expected, hit) {
      const before = s.describe().native;
      const answer = s.call(s.world.intern('BATCH'), s.world.heap.integer(BigInt(n)));
      assert.deepEqual(answer.map(x => s.world.heap.integerValue(x)), [BigInt(expected)]);
      const after = s.describe().native;
      assert.equal(after.kernelHits - before.kernelHits, Number(hit));
      assert.equal(after.kernelMisses - before.kernelMisses, Number(!hit));
    }
    for (const n of [0,1,3,256]) {
      let total = 0;
      for (let i=0; i<n; i++) for (let j=0; j<count; j++) total += (i+j)**2 + (n-i)**2;
      check(n,total,true);
    }
    s.evaluate('(defun affine-norm (x y) 7)');
    s.world.heap.collect();
    check(1,7*count,false);
    console.log('ANSWERS', count, direct, 'ok');
  } finally { s.close(); }
}

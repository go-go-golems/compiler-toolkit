// Probe Mid's sealed SSA nested under a non-SSA dispatcher, with a side exit.
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, SsaBuilder, verifyMid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const p = mid.program({
  mems: [{limits:{min:1,max:1}}],
  exports: [{kind:'memory',name:'memory',index:0}],
});
const f = p.declare('sum',[],[]);
p.define(f, b => {
  const outer = new MidControl(b), commit = outer.label('commit',['i64']), ordinary = outer.label('slow');
  const base = b['i32.const'](0), at = {align:3,offset:0};
  const word = x => b['i64.const'](BigInt(x)), n = b['i64.load'](base,at);
  const c = new MidControl(b), ssa = c.ssa = new SsaBuilder(b,['i64','i64']);
  const top = c.label('loop',[],true), step = c.label('step',[],true), done = c.label('done',[],true);
  ssa.adopt(ordinary.block);
  const read = i => ssa.readVar(i,b.current);
  const write = (i,v) => ssa.writeVar(i,b.current,v);
  write(0,word(0)); write(1,word(0)); c.goto(top);
  c.bind(top);
  c.branch(b['i64.ge_s'](read(0),n),done,step);
  c.bind(done);
  outer.goto(commit,read(1));
  c.bind(step);
  c.branchOut(b['i64.eq'](read(0),b['i64.load'](base,{align:3,offset:8})),ordinary);
  write(1,b['i64.add'](read(1),read(0)));
  write(0,b['i64.add'](read(0),word(1)));
  c.goto(top);
  for (const label of [top,step,done]) c.seal(label);
  assert.equal(ssa.zero.size,0);
  outer.bind(ordinary);
  outer.goto(commit,word(-1));
  const [value] = outer.bind(commit);
  b['i64.store'](base,value,at);
  outer.ret();
});
p.exportFunction('sum',f);
const program = p.finish();
program.ir.apply(tk.std.verifySSA).apply(verifyMid);
mid.standard.run(program.ir);
program.ir.apply(tk.std.verifySSA).apply(verifyMid);
const handle = nativeWindow(program,[2]);
try {
  // Scale control from the whole character-code range traversed by CL-PPCRE.
  const end = 0x110000n;
  for (const [n,fail,expected] of [[10n,-1n,45n],[10n,9n,-1n],[0n,0n,0n],
      [end,-1n,end*(end-1n)/2n],[end,end-1n,-1n]]) {
    const a = BigInt64Array.of(n,fail);
    handle.invoke(0,a);
    assert.deepEqual([...a],[expected,fail]);
    console.log('SSA',n,fail,...a,handle.bytes);
  }
} finally { handle.close(); }

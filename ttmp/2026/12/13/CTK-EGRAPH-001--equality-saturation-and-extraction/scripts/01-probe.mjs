// Compare opportunities exposed by different first rewrites on (x*2)+(y*2).
import {tk} from '@go-go-golems/compiler-toolkit';
const I=tk.ir('cost').use(tk.frag.cfg,tk.frag.ssa)
  .op('twice',{args:1,eval:([x])=>Math.imul(x,2)})
  .op('shift',{args:1,eval:([x])=>x<<1})
  .op('add',{args:2,eval:([x,y])=>(x+y)|0});
const base=I.module();
base.fn('f',['x','y'],(b,x,y)=>b.ret(b.add(b.twice(x),b.twice(y))));
const factor=tk.pass('factor').rules(tk.rules('factor',I)
  .rule('common').match('add(twice(x), twice(y))').to(({x,y},b)=>b.twice(b.add(x,y))));
const shift=tk.pass('shift').rules(tk.rules('shift',I)
  .rule('strength').match('twice(x)').to(({x},b)=>b.shift(x)));
for (const [order,a,b] of [['shift first',shift,factor],['factor first',factor,shift]]) {
  const mod=base.clone().apply(tk.seq(a,b,tk.std.dce));
  console.log(order,'shifts',mod.fn('f').values('shift').length,'result',mod.run('f',[20,1]));
}

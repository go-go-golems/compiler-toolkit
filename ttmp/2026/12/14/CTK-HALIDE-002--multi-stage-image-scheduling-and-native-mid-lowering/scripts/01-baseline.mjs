// Run with node --conditions=ctk-source. Counts, no local timings.
import { compile, execute } from '@go-go-golems/ctk-halide';
import { mid, verifyMid } from '@go-go-golems/ctk-mid';

const m = mid.program();
const twice = m.declare('twice', ['i32'], ['i32']);
m.define(twice, (b, x) => b.ret(b['i32.add'](x, x)));
m.exportFunction('twice', twice);
const p = m.finish();
p.ir.apply(verifyMid);
console.log('Mid nodes', p.ir.fns[0].values().length);

// A height of five covers a three-row window, a wrap and a partial two-row strip.
const g = compile({width:5,height:5}, {kind:'inline'}, {horizontal:[1,2,1],vertical:[1,2,1]});
const bytes = Uint8Array.from({length:49}, (_,i) => (i*i) % 256);
for (const s of [{kind:'inline'},{kind:'root'},{kind:'strip', rows:2},{kind:'rolling'}]) {
  const {output,producerEvaluations,peakScratchElements} = execute(g.set('schedule',s).get('plan'), bytes);
  console.log(s.kind, producerEvaluations, peakScratchElements, output.reduce((sum,x) => sum+x,0));
}
console.log('domain',g.runs('domain'),'plan',g.runs('plan'));

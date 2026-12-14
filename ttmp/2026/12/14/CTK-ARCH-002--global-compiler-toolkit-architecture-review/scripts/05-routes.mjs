// Composition experiment. Emit assembly as data only. No host runs or timing.
import {compile, execute} from '../../../../../../apps/halide/src/index.ts';
import {optimizeMid, verifyMid} from '@go-go-golems/ctk-mid';
import {compileMid} from '@go-go-golems/ctk-backend';
import {tk} from '@go-go-golems/compiler-toolkit';

const g = compile({width:3,height:3},{kind:'rolling'})
  .node('direct',['plan'], plan => input => execute(plan,input).output)
  .node('policy', () => 'baseline')
  .node('prepared',['mid','policy'], (program,policy) => {
    const ir = program.ir.clone();
    if (policy === 'standard') optimizeMid(ir);
    ir.apply(tk.std.verifySSA).apply(verifyMid);
    return {...program,ir};
  });
for (const target of ['x64','a64']) {
  g.node(target,['prepared'], p =>
    compileMid(p.module, p.ir.clone(), {features:p.features, target, verify:true, opt:false}).asm);
}
const values = p => p.ir.fns.reduce((n,fn) => n+fn.values().length,0);
const observations = [];
function request(output) {
  const value = g.get(output);
  const result = output === 'direct'
    ? {pixels:[...value(Uint8Array.from({length:25},(_,i)=>i))]}
    : {asmCharacters:value.length,rawValues:values(g.get('mid')),preparedValues:values(g.get('prepared'))};
  observations.push({output,...result,runs:Object.fromEntries(g.names.map(n=>[n,g.runs(n)]))});
}
request('direct');
request('x64');
request('a64');
g.set('policy','standard');
request('a64');
request('direct');
request('x64');
console.log(JSON.stringify(observations,null,2));

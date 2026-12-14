import { compile, describe, execute } from './index.ts';
const image = Uint8Array.from({length:25}, (_,i) => i+1);
const g = compile({width:3,height:3});
for (const schedule of [{kind:'inline'}, {kind:'root'}, {kind:'strip',rows:2}] as const) {
  g.set('schedule', schedule);
  const plan = g.get('plan');
  console.log(describe(plan), execute(plan,image));
}
console.log('domain runs',g.runs('domain'),'plan runs',g.runs('plan'));

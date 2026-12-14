// Count producer evaluations for a horizontal sum used in a vertical sum.
import {tk} from '@go-go-golems/compiler-toolkit';
const g = tk.graph('placement').node('shape',()=>[3,3])
  .node('domain',['shape'],([w,h])=>({w,h}))
  .node('placement',()=> 'inline')
  .node('plan',['domain','placement'],({w,h},placement)=>{
    let work=0, peak=0;
    const tile=placement==='root'?h:2;
    for(let y=0;y<h;y+=tile){
      const n=Math.min(h-y,tile);
      work+=placement==='inline'?3*w*n:w*(n+2);
      peak=Math.max(peak,placement==='inline'?0:w*(n+2));
    }
    return {placement,work,peak};
  });
for (const placement of ['inline','root','strip']) {
  g.set('placement',placement);
  console.log(g.get('plan'), 'domain runs', g.runs('domain'), 'plan runs',g.runs('plan'));
}

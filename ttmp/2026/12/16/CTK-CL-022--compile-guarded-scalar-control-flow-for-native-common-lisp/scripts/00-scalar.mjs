import assert from 'node:assert/strict';
import { Native, Session } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { loops } from './00-cases.mjs';

let current;
class Inspect extends Native {
  extend(graph, world) {
    const g = super.extend(graph, world);
    const {program, functions} = g.get('sites');
    for (const fn of functions) {
      if (fn.id === 0) continue;
      const code = program.functions[fn.id];
      const rows = [];
      for (const [pc,p] of [...fn.points].sort((a,b) => a[0]-b[0])) {
        const {op,span,...args} = code.instructions[pc];
        const detail = Object.entries(args).map(([k,v])=>k+'='+ (typeof v==='bigint' ? world.symbol(v).name : v)).join(' ');
        rows.push([pc,p.depth,p.effect[0],p.active.join(','),op,detail,p.normal.join(','),p.nonlocal.join(','),fn.calls.get(pc)].join('\t'));
      }
      console.log('IR',current,fn.id,fn.points.size,fn.resumes.length,fn.layout.words);
      console.log(rows.join('\n'));
    }
    return g;
  }
}
const baseline = process.argv.includes('--ordinary');
const events = [], s = new Session().use(new Inspect(nativeWindow)
  .specialize(c => !baseline || c.kind !== 'loop').observe(e => { if (e.id) events.push(e); }));
try {
  for (const [name,body,expected] of loops) {
    current = name;
    s.evaluate('(defun '+name+' (n) '+body+')');
    events.length = 0;
    const packet = s.evaluate('('+name+' 10)');
    assert.deepEqual(packet.map(x => s.world.heap.integerValue(x)),[BigInt(expected)]);
    if (!baseline && name !== 'store')
      assert.deepEqual(events.map(e => [e.op,e.kernel,e.invoked]), [['done',1,true]]);
    else assert.equal(events.some(e => e.kernel), false);
    const total = field => events.reduce((n,e)=>n+Number(e[field]),0);
    const ops = {};
    for (const {op} of events) ops[op] = (ops[op]??0)+1;
    console.log('RESULT',name,JSON.stringify({expected,requests:events.length,invoked:total('invoked'),
      steps:total('steps'),fast:total('fast'),miss:total('misses'),in:total('wordsIn'),out:total('wordsOut'),ops}));
  }
} finally { s.close(); }

// A captured trace, no simulator. Run via the ticket's 52-js-rv32 gate.
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compileSource, translate, compileWhole, recordProfile, printInstr } from '@go-go-golems/ctk-js';
import { optimizeMid, WASM3, importCount } from '@go-go-golems/ctk-mid';
import { compileRv32Mid } from '@go-go-golems/ctk-backend/rv32';
import { printAs } from '@go-go-golems/rv32';
import { Tracer, printFunction } from '@go-go-golems/ctk-workbench/trace';
import { examples } from '../../../../../../apps/workbench/src/js/projects.ts';

const name = 'twice';
const source = (await examples.find(p => p.spec.id === name).files())['main.js'];
const { program, refused } = compileSource(source);
assert.equal(refused.length,0);
const { module, skipped } = translate(program);
assert.equal(skipped.length,0);
const profile = recordProfile(module);
const steps = [];
function add(group,title,text) { steps.push({group,title,text}); }
const dump = snapshot => snapshot.lines.map(line => line.text).join('\n');
add('JS','Source',source);
add('Bytecode',name,[...program.functions.values()].find(f => f.id === name).instrs.map(i => i.offset+'  '+printInstr(i)).join('\n'));
add('Ign','Translate',dump(printFunction(module.fn(name),'ign')));
const p = compileWhole(module,{profile});
add('TJS','Speculate',dump(printFunction(p.tjs.fn(name),'tjs')));
const body = [name+'#direct',name+'#call'].find(n => p.names.includes(n));
assert.ok(body);
const mid = p.ir.fn(body);
const index = mid.meta.index;
console.log('Body',body,'index',index);
add('Mid','Lower',dump(printFunction(mid,'mid')));
function trace(group,ir,run) {
  const t = new Tracer([body], () => group, f => f.module === ir ? 'Mid' : 'RV32');
  const result = tk.instrument(t.instruments(),run);
  for (const s of t.result().functions[body] ?? []) {
    if (!s.ir || !s.changed) continue;
    const text = dump(s.ir);
    if (text !== steps.at(-1).text) add(s.ir.ir,s.stage,text);
  }
  return result;
}
trace('optimize',p.ir,() => optimizeMid(p.ir));
const ir = p.ir.clone();
const rv = trace('backend',ir,() => compileRv32Mid(p.shell,ir,{features:WASM3,verify:true}));
const f = rv.mir.fns.find(f => f.meta.index === index);
assert.ok(f);
const selected = dump(printFunction(f,'RV32'));
if (steps.at(-1).text !== selected) add('RV32','Machine IR',selected);
const asm = printAs([rv.funcs[index-importCount(p.shell,'func')]]);
assert.ok(asm.includes('f'+index+':'));
add('Assembly','RV32IMFC',asm);
console.log('Image',rv.image.length,'bytes',rv.funcs.length,'functions');
console.log('Steps',steps.map(s=>s.group+'/'+s.title).join(', '));
console.log('TRACE '+JSON.stringify({body,index,bytes:rv.image.length,functions:rv.funcs.length,steps}));

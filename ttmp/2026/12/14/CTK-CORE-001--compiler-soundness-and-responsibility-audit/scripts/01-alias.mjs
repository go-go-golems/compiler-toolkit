// Run with node --conditions=ctk-source. This is an isolated scratch IR.
import {tk} from '@go-go-golems/compiler-toolkit';
const ir=tk.ir('alias').use(tk.frag.cfg);
const m=ir.module();
m.fn('id',['n'],(b,n)=>b.ret(n));
const a=m.fn('id').params[0];
m.meta={info:{notes:[]}};
const facts=tk.attr('observations');
facts.set(a,{notes:[]});
const fork=m.clone(), b=fork.fn('id').params[0];
const sharedPayload=facts.get(a)===facts.get(b);
facts.get(b).notes.push('edited through copy');
fork.meta.info.notes.push('edited through copy');
const sourceAfterMutation={attr:[...facts.get(a).notes],meta:[...m.meta.info.notes]};
facts.set(b,{notes:['replacement']});
console.log(JSON.stringify({sameValue:a===b,sharedPayload,sourceAfterMutation,
 sourceAfterReplacement:facts.get(a).notes,copyAfterReplacement:facts.get(b).notes},null,2));

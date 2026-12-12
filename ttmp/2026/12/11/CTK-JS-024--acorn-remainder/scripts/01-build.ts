import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { jsWorkload, trainSize, trainJs, sizeOf } from '../../../../../../tools/bench-js/js.ts';
import { programSource } from '../../../../../../tools/bench-js/programs.ts';
import { buildWasiHost } from '@go-go-golems/ctk-wasm/run/native';
const [dir,label,name='acorn-parse'] = process.argv.slice(2);
const {capture,importProgram,translate,compileWhole,buildNative} = await import(dir+'/apps/js/src/index.ts');
const work=join(import.meta.dirname,'work'), base=join(work,name), out=base+'-'+label;
mkdirSync(join(work,'js'),{recursive:true});
const w=jsWorkload(name);
if (!existsSync(base+'.json')) {
 const profile=trainJs(work,name,trainSize(w),console.log);
 const source=w.kind==='program'?programSource(name,sizeOf(w,1,'run').consts,join(work,'js')):
   'const N = '+w.ign+';\n'+readFileSync('apps/js/bench/'+name+'.js','utf8');
 writeFileSync(base+'.js',source);
 const {listing,stdout}=capture(base+'.js');
 writeFileSync(base+'.stdout',stdout);
 writeFileSync(base+'.json',JSON.stringify({source,listing,profile}));
}
const {source,listing,profile}=JSON.parse(readFileSync(base+'.json','utf8'));
const {optimizeMid}=await import(dir+"/packages/mid/src/index.ts");
const p=compileWhole(translate(importProgram(listing,source)).module,{profile,tierUpOnEntry:false});
if(p.rejected.size) throw Error([...p.rejected.keys()].join());
writeFileSync(out+'.names',JSON.stringify(p.names));
for(const [stage,m] of [['tjs',p.tjs],['mid',p.ir]]) {
 const rows=m.fns.map(f=>[f.name,f.blocks.flatMap(b=>b.values().map(v=>v.kind))]);
 writeFileSync(out+'.'+stage,JSON.stringify(rows));
}
const native=join(work,'native');
buildWasiHost(native);
optimizeMid(p.ir);
console.log(label,buildNative(p,out+".so",{dir:native,optimize:false}).times);

import { fetchLadder } from "../../../../../../apps/js/ladder/fetch.ts";
import { existsSync, symlinkSync } from "node:fs";
import { jsWorkload, sizeOf, trainJs, trainSize, profileFile } from '../../../../../../tools/bench-js/js.ts';
import { programSource } from '../../../../../../tools/bench-js/programs.ts';
import { mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
const [work,name]=process.argv.slice(2), w=jsWorkload(name), train=trainSize(w)!;
mkdirSync(work+'/js',{recursive:true});
if (!existsSync(work+"/node_modules")) symlinkSync(fetchLadder(),work+"/node_modules");
for(const n of [1, name==='react-ssr'? 6:2,w.n])
  writeFileSync(work+'/'+name+n+'.js',programSource(name,sizeOf(w,n,'run').consts,work+'/js'));
trainJs(work,name,train,console.log);
copyFileSync(profileFile(work,name,train),work+'/'+name+'.json');

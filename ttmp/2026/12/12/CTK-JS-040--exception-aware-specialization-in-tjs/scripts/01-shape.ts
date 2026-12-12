import { readFileSync } from 'node:fs';
import { capture, importProgram, translate, speculateWhole, readProfile } from '@go-go-golems/ctk-js';
const pin = process.argv[2], file = pin + '/react-ssr6.js';
const { listing } = capture(file);
const { module } = translate(importProgram(listing, readFileSync(file,'utf8')));
const { tjs } = speculateWhole(module, {profile:readProfile(readFileSync(pin+'/react-ssr.json','utf8'))});
for(const f of tjs.fns) {
  if (!f.name.includes('renderElement')) continue;
  console.log(f.name);
  for(const b of f.blocks) {
    if (!b.values().some(v => /@(1231|1241|1374)$/.test(v.loc?.where??''))) continue;
    console.log(b.name, b.preds.map(x=>x.name));
    for(const v of b.values())console.log(v.ref,v.kind,JSON.stringify(v.attrs),v.loc?.where, v.args.map(x=>x.ref),v.uses.length,v.edges?.map(e=>[e.block.name,e.args.map(x=>x.ref)]));
  }
}

// From F12-OS root. Pass the compiler-toolkit repository as argument.
import {resolve} from "node:path";
import assert from "node:assert/strict";
const {tk}=await import(resolve(process.argv[2],
  "packages/toolkit/src/index.ts"));
const g=tk.graph("clunk")
  .doc({summary:"Which inputs affect a design point?"})
  .node("height",()=>34)
  .node("level",()=>0.5)
  .node("offset",["level"],e=>13*e)
  .node("local",["height","offset"],(y,dy)=>y+dy)
  .node("feet",()=>800)
  .node("screen",["local","feet"],(y,feet)=>feet+y);
g.stages().get("offset").doc(({unit})=>({
  summary:"Vertical change in "+(unit??"design units")
}));
const names=g.stages().describe().map(s=>s.name??s.key);
console.log(names,g.stages().get("offset").help({unit:"catalog units"}));
assert.equal(g.runs("offset"),0);
for(const [feet,e,expected] of [[800,.5,840.5],[801,.5,841.5],[801,1,848]]){
  if(feet===801 && e===.5)g.set("feet",feet);
  if(e===1)g.set("level",e);
  const y=g.get("screen");
  assert.equal(y,expected);
  console.log({feet,e,y,offset:g.runs("offset"),screen:g.runs("screen")});
}
assert.equal(g.runs("offset"),2);
assert.equal(g.runs("screen"),3);

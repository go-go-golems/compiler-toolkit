// Run from apps/js/src, giving the path to the consumer's bytecode.ts.
import {compileSource, HostRuntime, translate, printInstr} from '@go-go-golems/ctk-js/browser'
import {build} from 'esbuild'
import {resolve} from 'node:path'
const result=await build({
  entryPoints:[process.argv[2]],
  write:false,bundle:true,format:'esm',platform:'browser',conditions:['ctk-source'],
  plugins:[{name:'compiler-worktree', setup(b) {
    b.onResolve({filter:/^\.\.\/compiler-toolkit\//}, a=>({path:resolve(a.path.slice('../compiler-toolkit/apps/js/src/'.length))}))
  }}]
})
const {encode,decode}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
const src='const tag=(parts,x)=>[parts[0] === undefined, parts.raw[0], x]; return tag`\\unicode${7}`';
const {program}=compileSource(src);const wire=JSON.stringify(encode(src,program,src));
const p=decode(JSON.parse(wire));const t=translate(p);console.log(new HostRuntime(t.module).main(),wire.length);for(const i of p.root.instrs)if(i.name==='GetTemplateObject') console.log(i.offset, printInstr(i),p.root.positions.get(i.offset),p.root.constants[i.operands[0]])

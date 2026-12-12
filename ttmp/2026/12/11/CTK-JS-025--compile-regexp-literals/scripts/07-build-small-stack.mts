// From the root, extract the baseline once with git archive (report). One invocation per native image.
import { buildSync } from 'esbuild';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildWasiHost } from '@go-go-golems/ctk-wasm/run/native';
import { optimizeMid } from '@go-go-golems/ctk-mid';
const [name, version] = process.argv.slice(2);
const js = version === 'stack' ? await import('./work/apps-stack/js/src/index.ts') : await import('@go-go-golems/ctk-js');
const work = resolve(import.meta.dirname, 'work');
const semver = name === 'semver';
const base = work + '/' + name;
function program(train: boolean) {
  const driver = readFileSync('tools/bench-js/programs/'+name+'-many.driver.js','utf8');
  const k = semver ? (train ? 50 : 200) : (train ? 300 : 2000);
  const seed = (semver ? 7 : 11) * (train ? 10 : 1);
  const source = buildSync({
    stdin: { contents: driver, resolveDir: work, sourcefile: name+'-many.driver.js' },
    write:false, bundle:true, platform:'node', format:'iife', define:{'process.env.NODE_ENV':'"production"'},
    banner:{js:'const N = 1;\nconst K = '+k+';\nconst SEED = '+seed+';\n'},
  }).outputFiles[0].text;
  const file = base+(train ? '-train' : '')+'.js';
  writeFileSync(file,source);
  const cap = js.capture(file);
  if(cap.status !== 0) throw Error(cap.stderr);
  const {module, skipped} = js.translate(js.importProgram(cap.listing,source));
  if(skipped.length) throw Error(String(skipped[0].error));
  return {module,stdout:cap.stdout};
}
const prof = base+'.profile';
if(!existsSync(prof)) {
  const {module,stdout} = program(true);
  let out = '';
  const global = Object.create(globalThis,{ console:{value:{log:(...a:unknown[])=>{out+=a.join(' ')+'\n'}}}});
  const profile = js.recordProfile(module,{global,write:t=>{out+=t}});
  if (out !== stdout) throw Error(out+' vs '+stdout);
  writeFileSync(prof,js.writeProfile(profile));
}
function compile() {
  const {module,stdout} = program(false);
  const p = js.compileWhole(module,{profile:js.readProfile(readFileSync(prof,'utf8'))});
  if(p.rejected.size) throw Error([...p.rejected.keys()].join(', '));
  writeFileSync(base+'.'+version+'.names',JSON.stringify(p.names));
  writeFileSync(base+'.'+version+'.expected',stdout);
  console.log(stdout.trim(), p.names.filter(x=>/RegExp(Compile|ExecRaw|PrototypeSplit|PrototypeReplace)|LiteralMatch/.test(x)));
  return {ir:p.ir,shell:p.shell};
}
const input = compile();
optimizeMid(input.ir);
const dir=work+'/native';
buildWasiHost(dir);
js.buildNative(input,base+'.'+version+'.so',{dir,optimize:false});

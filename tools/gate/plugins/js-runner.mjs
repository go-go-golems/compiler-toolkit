// Trusted local JS runner. The existing agent supervises this worker and its
// child processes, enforces its timeout, and checks its structured records.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { parseArgs } from 'node:util';
import { loadRegistry, parameters } from './driver.mjs';
import { evaluate } from './planner.mjs';
const {values:v}=parseArgs({options:{runner:{type:'string'},args:{type:'string'},records:{type:'string'},work:{type:'string'},plugin:{type:'string',multiple:true}}});
const repo=process.cwd();
const registry=await loadRegistry(repo,v.plugin??[]);
const runner=registry.runners.get(v.runner);
if(!runner||!v.records||!v.work||!v.args)throw Error('missing runner or execution arguments');
const args=parameters(runner,JSON.parse(v.args));
const work=resolve(v.work);
mkdirSync(work,{recursive:true});
const within=(root,p)=>{
  if(typeof p!=='string'||isAbsolute(p)||relative(root,resolve(root,p)).split(/[\\/]/)[0]==='..')throw Error('path escapes root: '+p);
  return resolve(root,p);
};
const records=new Map(), cases=new Set();
const observe=Object.freeze({
  test({key='tests',id,status,detail}){
    if(typeof key!=='string'||!key||typeof id!=='string'||!id||!['pass','fail','skip'].includes(status))throw Error('invalid observation');
    const identity=JSON.stringify([key,id]);
    if(cases.has(identity))throw Error('duplicate case '+id);
    cases.add(identity);
    if(!records.has(key))records.set(key,{key,passed:0,failed:0,skipped:0,detail:{tests:[]}});
    const r=records.get(key);
    r[{pass:'passed',fail:'failed',skip:'skipped'}[status]]++;
    r.detail.tests.push({id,status,detail});
  },
});
function exec(command,argv=[],options={}){
  if(typeof command!=='string'||!Array.isArray(argv)||argv.some(x=>typeof x!=='string'))throw Error('exec takes command and argv strings');
  return new Promise((resolveResult,reject)=>{
    const p=spawn(command,argv,{cwd:within(repo,options.cwd??'.'),env:{...process.env,...options.env},stdio:['ignore','pipe','pipe'],shell:false});
    let stdout='',stderr='';
    const limit=8*1024*1024;
    const collect=(chunk,which)=>{
      if(which==='stdout')stdout+=chunk;else stderr+=chunk;
      if(stdout.length+stderr.length>limit){p.kill();reject(Error('process output limit exceeded'));}
    };
    p.stdout.on('data',d=>collect(d.toString(),'stdout'));p.stderr.on('data',d=>collect(d.toString(),'stderr'));
    p.on('error',reject);
    p.on('close',(exitCode,signal)=>resolveResult({exitCode,signal,stdout,stderr}));
  });
}
const ctx=Object.freeze({
  repo,work,exec,observe,
  fs:Object.freeze({readText:p=>readFileSync(within(repo,p),'utf8'),readJSON:p=>JSON.parse(readFileSync(within(repo,p),'utf8'))}),
  artifacts:Object.freeze({json:(p,value)=>{const dest=within(work,p);writeFileSync(dest,JSON.stringify(value,null,2)+'\n');return dest;}}),
  temp:Object.freeze({file:p=>within(work,p)}),
  log:line=>console.log(String(line)),
});
await evaluate(runner.handler,ctx,args);
if(!records.size)throw Error('runner produced no observations');
writeFileSync(v.records,JSON.stringify({schema:'ctk-records/1',runner:v.runner,records:[...records.values()]})+'\n');
if([...records.values()].some(r=>r.failed)||![...records.values()].some(r=>r.passed))process.exitCode=1;

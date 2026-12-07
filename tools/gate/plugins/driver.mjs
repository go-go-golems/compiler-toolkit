import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Registry, check } from './sdk.mjs';
import { digest, evaluate, executePlan, planTask, serial } from './planner.mjs';
import { SUITES } from '../suites.ts';
import { affected, readWorkspaces, ticketReaders } from '../select.ts';
import { treeInfo } from '../cache.ts';
import { HOSTS } from '../hosts.ts';

const git = (repo,...args) => execFileSync('git',['-C',repo,...args],{encoding:'utf8',maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']});
const safePath = (repo,path) => {
  if(typeof path!=='string'||isAbsolute(path)||relative(repo,resolve(repo,path)).split(/[\\/]/)[0]==='..') throw Error('path outside repository: '+path);
  return path;
};
const eventNames = ['test','checkpoint','integrate','pr','diagnose'];
function atomic(path,value) {
  const tmp=path+'.'+process.pid+'.tmp';
  writeFileSync(tmp,JSON.stringify(serial(value),null,2)+'\n'); renameSync(tmp,path);
}
function filesIn(dir) {
  if(!existsSync(dir)) return [];
  return readdirSync(dir,{withFileTypes:true}).filter(x=>x.isFile()&&/\.(mjs|js)$/.test(x.name)).map(x=>join(dir,x.name)).sort();
}
export async function loadRegistry(repo, extra=[]) {
  const registry=new Registry();
  const files=[...filesIn(join(repo,'tools/gate/plugins/examples')),...filesIn(join(repo,'.gate')), ...filesIn(join(repo,'.gate/plugins')), ...extra.map(p=>resolve(repo,p))];
  const ids=new Set();
  for(const file of [...new Set(files)]) {
    const plugin=(await import(pathToFileURL(file).href)).default;
    if(plugin?.schema!=='ctk-gate-plugin/1') throw Error('not a Gate plugin: '+file);
    if(ids.has(plugin.id)) throw Error('duplicate plugin '+plugin.id);
    ids.add(plugin.id); await plugin.build(registry);
  }
  return registry;
}
export function catalogOf(registry) {
  const catalog=new Map(SUITES.map(s=>[s.name,{
    id:s.name,legacy:s,tags:[s.name.split('/')[0],...(s.engine?[s.engine]:[]),...s.workspaces],workspaces:s.workspaces,engine:s.engine,optIn:s.optIn,minutes:s.minutes,
  }]));
  for(const [id,c] of registry.checks) {
    if(catalog.has(id)) throw Error('check shadows built-in suite: '+id);
    catalog.set(id,{...c,requiresParameters:Object.values(c.parameters).some(p=>p.default===undefined),customRunner:registry.runners.get(c.runner?.kind)});
  }
  return catalog;
}
function bind(value,params) {
  if(value?.op==='param') {
    if(!Object.hasOwn(params,value.name)) throw Error('unknown parameter '+value.name);
    return params[value.name];
  }
  if(Array.isArray(value)) return value.map(v=>bind(v,params));
  if(value&&typeof value==='object'&&!(value instanceof RegExp)) return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,bind(v,params)]));
  return value;
}
export function parameters(c,provided) {
  const out=Object.create(null);
  for(const k of Object.keys(provided)) if(!Object.hasOwn(c.parameters,k)) throw Error('unknown parameter '+k+' for '+c.id);
  for(const [k,p] of Object.entries(c.parameters)) {
    const v=provided[k]??p.default;
    if(v===undefined|| (p.type==='string'&&typeof v!=='string') || (p.type==='integer'&&!Number.isInteger(v)) || (p.type==='boolean'&&typeof v!=='boolean') || (p.type==='enum'&&!p.values.includes(v)) || (p.min!==undefined&&v<p.min)) throw Error('invalid parameter '+k+' for '+c.id);
    out[k]=v;
  }
  return out;
}
function variants(matrix) {
  let rows=[{}];
  for(const [key,values] of Object.entries(matrix)) {
    if(!Array.isArray(values)||!values.length) throw Error('empty matrix '+key);
    rows=rows.flatMap(row=>values.map(v=>({...row,[key]:String(v)})));
  }
  return rows;
}
export function lower(request,catalog,repo,hosts) {
  const c=catalog.get(request.id);
  if(!c) throw Error('unknown check '+request.id);
  const id='plugin/'+request.id.replace(/[^a-zA-Z0-9_/-]/g,'_')+'/'+digest([request,hosts]).slice(0,16);
  if(c.legacy) {
    if(Object.keys(request.parameters??{}).length) throw Error('built-in suite accepts no parameters: '+request.id);
    return [{...c.legacy,name:id,tiers:['full'],optIn:false,engine:undefined}];
  }
  const b=bind(c,parameters(c,request.parameters??{}));
  const runner=b.runner;
  if(!runner) throw Error('check has no runner: '+c.id);
  if(runner.kind==='legacy') {
    const base=catalog.get(runner.options.name)?.legacy;
    if(!base) throw Error('unknown built-in suite '+runner.options.name);
    return [{...base,name:id,tiers:['full'],optIn:false,engine:undefined,env:{...base.env,...b.env}}];
  }
  const arch=b.arch??(hosts?.length?hosts.map(h=>HOSTS[h]?.arch):['x64']);
  if(arch.some(a=>!['x64','arm64'].includes(a))) throw Error('invalid architecture or host');
  const base={name:id,what:b.description??c.id,cwd:'.',argv:[],env:b.env,report:'exit',arch:[...new Set(arch)],jobs:b.jobs??1,minutes:b.minutes??0.1,timeout:b.timeout??5,workspaces:b.workspaces,tiers:['full'],data:b.data,engine:undefined,expect:{ok:{min:1}}};
  const o=runner.options;
  if(runner.kind==='node') {
    const cwd=safePath(repo,o.cwd??'.');
    if(!o.files?.length) throw Error('node test needs explicit files: '+c.id);
    for(const f of o.files) {
      safePath(resolve(repo,cwd),f);
      if(!existsSync(join(repo,cwd,f))) throw Error('missing test file '+join(cwd,f));
    }
    if(o.mode!==undefined&&!['on','off','both'].includes(o.mode)) throw Error('invalid checks mode');
    const modes=o.mode==='both'?['0','1']:o.mode==='on'?['1']:o.mode==='off'?['0']:undefined;
    if(modes&&Object.hasOwn(b.matrix,'TK_CHECKS')) throw Error('duplicate checks mode matrix');
    const matrix={...b.matrix,...(modes?{TK_CHECKS:modes}:{})};
    const pattern=o.pattern instanceof RegExp?'/'+o.pattern.source+'/'+o.pattern.flags:o.pattern;
    if(pattern!==undefined&&typeof pattern!=='string') throw Error('invalid name pattern');
    return variants(matrix).flatMap((env,i)=>o.files.map((file,j)=>{
      const mode=env.TK_CHECKS??b.env.TK_CHECKS??'0';
      const key=mode!==''&&mode!=='0'&&mode!=='false'?'checks-on':'checks-off';
      return {...base,name:id+'/'+i+'/'+j,cwd,report:'records',
        argv:['node','--conditions=ctk-source','--stack-size=4000', 'REPLACE_RUNNER', '--records','{records}','--file',file,...(pattern!==undefined?['--names',pattern]:[])],
        env:{...b.env,...env,TK_CHECKS:mode},
        expect:{[key]:{min:Math.max(1,b.expect.min??1)}}};
    }));
  }
  if(runner.kind==='command') {
    if(!Array.isArray(o.argv)||!o.argv.length||o.argv.some(a=>typeof a!=='string')) throw Error('command requires argv strings');
    if(!['exit','records'].includes(o.report)) throw Error('unsupported command report');
    if(o.report==='records'&&!Object.keys(b.expect.records??{}).length) throw Error('record runner needs expected keys');
    return variants(b.matrix).map((env,i)=>({...base,name:id+'/'+i,cwd:safePath(repo,o.cwd),argv:o.argv,report:o.report,env:{...b.env,...env},expect:o.report==='records'?b.expect.records:{ok:{min:1}}}));
  }
  if(c.customRunner) {
    if(hosts?.some(h=>h!=='laptop')) throw Error('custom JS runners are local-only in this prototype: '+c.id);
    const args=parameters(c.customRunner,o);
    if(!Object.keys(b.expect.records??{}).length) throw Error('custom JS runner needs expected record keys');
    return variants(b.matrix).map((env,i)=>({...base,name:id+'/'+i,cwd:'.',argv:['node','--conditions=ctk-source','--stack-size=4000','tools/gate/plugins/js-runner.mjs','--runner',runner.kind,'--args',JSON.stringify(args),'--records','{records}','--work','{work}'],report:'records',env:{...b.env,...env},expect:b.expect.records}));
  }
  throw Error('unknown runner '+runner.kind);
}

export function context(repo,catalog,task,state,base) {
  const snapshot=treeInfo(repo);
  const mergeBase=git(repo,'merge-base','HEAD',base).trim();
  const baseline=state.start??snapshot.hash;
  const previous=state.previous??baseline;
  const changed=async since=>{
    const ref=since==='merge-base'?mergeBase:since==='task-start'?baseline:since==='last-invocation'?previous:since;
    return git(repo,'diff','--name-only','--no-renames','-z',ref,snapshot.hash).split('\0').filter(Boolean);
  };
  return Object.freeze({
    repo,task:task.id,snapshot:Object.freeze(snapshot),catalog,
    changed, affected:async since=>affected(readWorkspaces(repo),await changed(since),ticketReaders(repo)),
    git:Object.freeze({changedFiles:async ({since='merge-base'}={})=>(await changed(since)).map(path=>({path,exists:existsSync(join(repo,path))}))}),
    history:Object.freeze({latest:request=>state.history?.[typeof request==='string'?request:request.id]}),
    fs:Object.freeze({readJSON:path=>JSON.parse(readFileSync(join(repo,safePath(repo,path)),'utf8'))}),
    workspace:Object.freeze({ownerOf:path=>readWorkspaces(repo).sort((a,b)=>b.dir.length-a.dir.length).find(w=>path.startsWith(w.dir+'/'))?.dir}),
  });
}

export async function pluginMain(repo,argv,runGate) {
  const [command,...args]=argv;
  const opts={extra:[],base:'origin/main',noCache:false,json:false};
  const positional=[];
  for(let i=0;i<args.length;i++){
    const a=args[i];
    const value=()=>{if(i+1===args.length) throw Error(a+' needs value');return args[++i];};
    if(a==='--plugin')opts.extra.push(value());
    else if(a==='--base')opts.base=value();
    else if(a==='--hosts')opts.hosts=value().split(',');
    else if(a==='--event')opts.event=value();
    else if(a==='--json')opts.json=true;
    else if(a==='--no-cache')opts.noCache=true;
    else if(a==='--dry-run')opts.dryRun=true;
    else if(a==='--param') { const [k,...v]=value().split('='); (opts.parameters??={})[k]=JSON.parse(v.join('=')); }
    else if(a.startsWith('--'))throw Error('unknown option '+a);
    else positional.push(a);
  }
  const registry=await loadRegistry(repo,opts.extra);
  const catalog=catalogOf(registry);
  const print=value=>console.log(JSON.stringify(serial(value),null,2));
  if(command==='list') { print({tasks:[...registry.tasks.keys()],checks:[...catalog.keys()]});return 0; }
  if(command==='describe') {
    const item=registry.tasks.get(positional[0])??catalog.get(positional[0]);
    if(!item)throw Error('unknown task or check '+positional[0]);print(item);return 0;
  }
  const dir=join(repo,'.gate','state');mkdirSync(dir,{recursive:true});
  const active=join(dir,'active');
  if(command==='use') {
    if(!registry.tasks.has(positional[0]))throw Error('unknown task '+positional[0]);
    writeFileSync(active,positional[0]+'\n');return 0;
  }
  const name=positional[0]??(existsSync(active)?readFileSync(active,'utf8').trim():undefined);
  if(!name)throw Error('task required (gate list, gate use TASK)');
  const task=command==='run'?{id:'run:'+name,scope:[],concerns:[],obligations:[],events:{test:{rules:[{op:'require',requests:[check(name,opts.parameters??{})]}],steps:[]}}}:registry.tasks.get(name);
  if(!task)throw Error('unknown task '+name);
  const statePath=join(dir,digest(task.id)+'.json');
  const state=existsSync(statePath)?JSON.parse(readFileSync(statePath,'utf8')):{history:Object.create(null),events:{}};
  if(command==='status'){ const currentTree=treeInfo(repo).hash; print({task:name,...state,events:Object.fromEntries(Object.entries(state.events).map(([k,v])=>[k,{...v,stale:v.snapshot!==currentTree}])),currentTree});return 0; }
  const event=opts.event??(eventNames.includes(command)?command:'test');
  const ctx=context(repo,catalog,task,state,opts.base);
  const plan=await planTask(registry,task,event,ctx);
  // Validate concrete requests before running anything, including dry runs.
  const hostNames=(s,r)=>opts.hosts??s.hosts??catalog.get(r.id).hosts??(catalog.get(r.id).customRunner?['laptop']:undefined)??(event==='test'||event==='diagnose'?['laptop']:['uu','bling']);
  const compile=(s,r)=>{
    const hosts=hostNames(s,r);
    if(!hosts.length||hosts.some(h=>!HOSTS[h]))throw Error('unknown or empty host selection: '+hosts.join(','));
    const suites=lower(r,catalog,repo,hosts);
    for(const suite of suites){
      // Explicit host choice restricts the architecture matrix. Missing selected
      // architectures are not treated as success by the executor.
      suite.arch=suite.arch.filter(a=>hosts.some(h=>HOSTS[h]?.arch===a));
      if(!suite.arch.length)throw Error('no compatible host for '+r.id);
      if(suite.argv.includes('tools/gate/plugins/js-runner.mjs')) {
        for(const p of opts.extra)suite.argv.push('--plugin',resolve(repo,p));
      }
      suite.argv=suite.argv.map(a=>a==='REPLACE_RUNNER'?relative(join(repo,suite.cwd),join(repo,'tools/gate/plugins/node-runner.mjs')):a);
    }
    return {hosts,suites};
  };
  for(const s of plan.steps)for(const r of s.requests)compile(s,r);
  if(command==='plan'||opts.dryRun){print({...plan,execution:plan.steps.map(s=>({step:s.id,checks:s.requests.map(r=>({request:r,...compile(s,r)}))}))});return 0;}
  state.start??=ctx.snapshot.hash;
  const outcome=await executePlan(plan,ctx,async steps=>{
    const groups=new Map(), results=new Map();
    for(const s of steps)for(const r of s.requests){
      const {hosts,suites}=compile(s,r);
      const key=hosts.join(',');
      if(!groups.has(key))groups.set(key,{hosts,suites:new Map(),owners:[]});
      const group=groups.get(key);
      suites.forEach(suite=>group.suites.set(suite.name,suite));
      group.owners.push({step:s.id,request:r,suites:suites.map(suite=>suite.name)});
    }
    for(const group of groups.values()){
      const run=await runGate({repo,tier:'full',suites:[...group.suites.values()],only:[...group.suites.keys()],hostNames:group.hosts,noCache:true,log:line=>console.error(line)});
      const stable=treeInfo(repo).hash===ctx.snapshot.hash&&run.tree.hash===ctx.snapshot.hash;
      for(const owner of group.owners){
        const jobs=run.jobs.filter(j=>owner.suites.includes(j.suite));
        const expected=owner.suites.reduce((n,id)=>n+group.suites.get(id).arch.length,0);
        const verdicts=run.verdicts.filter(v=>owner.suites.includes(v.suite));
        const pass=stable&&jobs.length===expected&&verdicts.length>0&&verdicts.every(v=>v.ok)&&!run.hosts.some(h=>h.error);
        const previous=results.get(owner.step);
        const result={stepId:owner.step,verdict:pass&&previous?.verdict!=='fail'?'pass':'fail',runs:[...(previous?.runs??[]),run.id],jobs:[...(previous?.jobs??[]),...jobs],verdicts:[...(previous?.verdicts??[]),...verdicts]};
        results.set(owner.step,result);
        state.history[owner.request.id]={verdict:pass?'pass':'fail',run:run.id,snapshot:ctx.snapshot.hash,parameters:owner.request.parameters};
      }
    }
    return results;
  });
  if(treeInfo(repo).hash!==ctx.snapshot.hash)outcome.verdict='fail';
  state.previous=ctx.snapshot.hash;state.events[event]={verdict:outcome.verdict,snapshot:ctx.snapshot.hash,at:new Date().toISOString()};
  state.last={plan:serial(plan),outcome:serial(outcome)};
  atomic(statePath,state);
  if(opts.json)print(outcome);else {
    for(const r of outcome.results)console.log(r.verdict.toUpperCase(),r.stepId,(r.runs??[]).join(','));
    console.log(outcome.verdict.toUpperCase(),name,event,'; deferred:',plan.deferred.length);
  }
  return outcome.verdict==='pass'?0:1;
}

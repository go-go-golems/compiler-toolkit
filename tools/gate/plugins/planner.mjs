import { createHash } from 'node:crypto';
import { Plan, check } from './sdk.mjs';

export function glob(pattern, value) {
  const escaped = pattern.split('**').map(part => part.split('*').map(s => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&')).join('[^/]*')).join('.*');
  return new RegExp('^' + escaped + '$').test(value);
}
export function serial(value) {
  if (value instanceof RegExp) return { regex: value.source, flags: value.flags };
  if (Array.isArray(value)) return value.map(serial);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([k]) => k !== 'fn').map(([k,v]) => [k,serial(v)]));
  return value;
}
export const digest = value => createHash('sha256').update(JSON.stringify(serial(value))).digest('hex');
export async function evaluate(value, ctx, ...args) {
  if (value?.op === 'runtime') return value.fn(ctx, ...args, value.options);
  if (Array.isArray(value)) return Promise.all(value.map(v => evaluate(v, ctx, ...args)));
  if (value && typeof value === 'object' && !(value instanceof RegExp))
    return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k,v]) => [k,await evaluate(v,ctx,...args)])));
  return value;
}
async function condition(x, ctx) {
  if (typeof x === 'boolean') return x;
  switch (x.op) {
    case 'runtime': { const result = await evaluate(x,ctx); if (typeof result !== 'boolean') throw Error('condition must return boolean'); return result; }
    case 'changed': return (await ctx.changed(x.since ?? 'merge-base')).some(f => x.paths.some(p => glob(p,f)));
    case 'all': for (const item of x.inputs) if (!await condition(item,ctx)) return false; return true;
    case 'any': for (const item of x.inputs) if (await condition(item,ctx)) return true; return false;
    case 'not': return !await condition(x.input,ctx);
    default: throw Error('unknown condition ' + x.op);
  }
}
export async function expand(request, ctx) {
  if (request?.op === 'runtime') return expand(await evaluate(request,ctx),ctx);
  if (Array.isArray(request)) return (await Promise.all(request.map(r=>expand(r,ctx)))).flat();
  if (request?.data?.op === 'select') request = request.data;
  if (request?.op === 'check') {
    if (!ctx.catalog.has(request.id)) throw Error('unknown check ' + request.id);
    return [await evaluate(request,ctx)];
  }
  if (request?.op !== 'select') throw Error('invalid check request');
  let candidates = [...ctx.catalog.values()].filter(c => !c.requiresParameters && (!c.optIn || request.includeOptIn) && (!['interp','rv32emu'].includes(c.engine) || request.engines?.includes(c.engine)));
  for (const {kind,value} of request.filters) {
    const next = [];
    const impact = kind === 'affected' ? await ctx.affected(value.since ?? 'merge-base') : null;
    for (const c of candidates) {
      let ok;
      switch (kind) {
        case 'name': ok = glob(value,c.id); break;
        case 'tag': ok = c.tags.includes(value); break;
        case 'workspace': ok = c.workspaces.includes(value); break;
        case 'attributeContains': ok = c.attributes?.[value.key]?.includes(value.value); break;
        case 'affected': ok = impact.all || c.workspaces.some(w=>impact.dirs.has(w) || impact.docs.has(w)); break;
        case 'where': ok = await evaluate(value,ctx,c); break;
        default: throw Error('unknown filter '+kind);
      }
      if (ok) next.push(c);
    }
    candidates = next;
  }
  if (request.order) {
    const {key,order} = request.order;
    candidates.sort((a,b)=> ((a[key]??a.attributes?.[key]??0) - (b[key]??b.attributes?.[key]??0)) * (order==='descending'?-1:1) || a.id.localeCompare(b.id));
  }
  if (request.take !== undefined) {
    if (!Number.isInteger(request.take) || request.take < 0) throw Error('invalid selector limit');
    candidates = candidates.slice(0,request.take);
  }
  return candidates.map(c=>check(c.id));
}
export function duration(value) {
  if (value === undefined) return Infinity;
  if (typeof value === 'number' && Number.isFinite(value) && value>=0) return value;
  const m = /^(\d+(?:\.\d+)?)(ms|s|m)$/.exec(value);
  if (!m) throw Error('invalid budget '+value);
  return Number(m[1])*({ms:1,s:1000,m:60000}[m[2]]);
}
export function topo(steps) {
  const map = new Map(steps.map(s=>[s.id,s]));
  if (map.size!==steps.length) throw Error('duplicate step');
  const visiting = new Set(), done = new Set(), result = [];
  function visit(s) {
    if (done.has(s.id)) return;
    if (visiting.has(s.id)) throw Error('cycle at '+s.id);
    visiting.add(s.id);
    for (const edge of s.after) {
      const dependency=map.get(edge.id);
      if (!dependency) throw Error('unknown dependency '+edge.id);
      if (!['pass','completion'].includes(edge.on)) throw Error('invalid dependency condition');
      visit(dependency);
    }
    visiting.delete(s.id); done.add(s.id); result.push(s);
  }
  steps.forEach(visit); return result;
}
export async function planTask(registry, task, event, ctx) {
  const source=task.events[event];
  if (!source) throw Error('task '+task.id+' has no event '+event);
  const steps=[], entries=[], annotations=[], areas=new Set(), obligations=[];
  const add = async (request, required, reason, options={}, hosts=source.hosts) => {
    const requests=await expand(request,ctx);
    if (required && !requests.length && !options.allowEmpty) throw Error('required selector matched nothing: '+reason);
    for (const r of requests) entries.push({request:r,required,reason,priority:options.priority??0,hosts});
  };
  async function rules(p, reason, hosts=source.hosts) {
    hosts=p.hosts??hosts;
    for (const r of p.rules) {
      if (r.op==='when') { if(await condition(r.condition,ctx)) await rules(r.plan,reason+': condition matched',hosts); }
      else if (r.op==='mutate') {
        const draft=new Plan();
        await evaluate(r.handler,ctx,draft);
        await rules(draft.data,reason+': '+r.handler.id,hosts);
      } else {
        for(const request of r.requests) await add(request,r.op==='require',reason,r.options??{},hosts);
      }
    }
    for(const s of p.steps) {
      const requests=await expand(s.requests,ctx);
      if(!requests.length) throw Error('empty step '+s.id);
      steps.push({...s,requests,hosts:s.hosts??hosts});
    }
  }
  await rules(source,'task '+task.id+' / '+event);
  if(task.impact?.concerns) task.concerns.forEach(a=>areas.add(a));
  if(task.impact?.changed) {
    const files=await ctx.changed('merge-base');
    for(const a of registry.areas.values()) if(files.some(f=>a.files.some(p=>glob(p,f)))) areas.add(a.id);
  }
  if(task.impact?.transitive) for(const id of areas) {
    const a=registry.areas.get(id); if(!a) throw Error('unknown semantic area '+id);
    a.affects.forEach(x=>areas.add(x));
  }
  if(task.impact?.verify) for(const id of areas) {
    const a=registry.areas.get(id); if(!a) throw Error('unknown semantic area '+id);
    for(const r of a.events[event]??[]) await add(r,true,'semantic area '+id);
  }
  for(const o of task.obligations) {
    obligations.push({id:o.id,due:o.due,description:o.description,active:o.due===event});
    if(o.due===event) for(const r of o.requests) await add(r,true,'obligation '+o.id);
  }
  const unique=new Map();
  for(const e of entries) {
    const key=digest([e.request,e.hosts]);
    const old=unique.get(key);
    if(old) { old.required ||= e.required; old.priority=Math.max(old.priority,e.priority); old.reasons.push(e.reason); }
    else unique.set(key,{...e,reasons:[e.reason]});
  }
  const budget=duration(source.budget);
  const chosen=[...unique.values()].sort((a,b)=>Number(b.required)-Number(a.required)||b.priority-a.priority);
  let remaining=budget;
  const deferred=[];
  for(const e of chosen) {
    const cost=(ctx.catalog.get(e.request.id).minutes??0.1)*60000;
    if(!e.required && cost>remaining) { deferred.push(e); continue; }
    remaining-=cost;
    steps.push({id:'check:'+digest([e.request,e.hosts]).slice(0,20),requests:[e.request],hosts:e.hosts,after:[],hooks:[],reasons:e.reasons,optional:!e.required});
  }
  if(!steps.length && !deferred.length) throw Error('empty task plan');
  return {schema:'ctk-gate-plugin-plan/1',task:task.id,event,budgetMs:Number.isFinite(budget)?budget:null,areas:[...areas],obligations,annotations,deferred,steps:topo(steps)};
}

// Executor is injected: the DAG is usable without a repository or host.
// Hooks may append descendants; they cannot change existing results.
export async function executePlan(plan,ctx,execute) {
  let steps=[...plan.steps]; const results=new Map();
  while(results.size<steps.length) {
    const ready=steps.filter(s=>!results.has(s.id)&&s.after.every(e=>results.has(e.id)));
    if(!ready.length) throw Error('execution graph stalled');
    // Batch independent nodes so a backend can reuse host preparation.
    const runnable=ready.filter(s=>s.after.every(e=>e.on==='completion'||results.get(e.id).verdict==='pass'));
    for(const s of ready) if(!runnable.includes(s)) results.set(s.id,{stepId:s.id,verdict:'blocked'});
    const outcomes=await execute(runnable);
    for(const s of runnable) {
      const result=outcomes.get(s.id);
      if(!result) throw Error('executor omitted '+s.id);
      results.set(s.id,result);
    }
    for(const s of runnable) for(const hook of s.hooks??[]) {
      const draft=new Plan();
      await evaluate(hook,ctx,results.get(s.id),draft);
      if(draft.data.rules.length) throw Error('result hooks must append steps, not plan rules');
      for(const node of draft.data.steps) {
        const requests=await expand(node.requests,ctx);
        if(!requests.length) throw Error('empty dynamic step '+node.id);
        steps.push({...node,requests,hosts:node.hosts??s.hosts,after:[...node.after,{id:s.id,on:'completion'}]});
      }
      steps=topo(steps);
    }
  }
  return {steps,results:[...results.values()],verdict:[...results.entries()].every(([id,r])=>r.verdict==='pass'||steps.find(s=>s.id===id).diagnostic)?'pass':'fail'};
}

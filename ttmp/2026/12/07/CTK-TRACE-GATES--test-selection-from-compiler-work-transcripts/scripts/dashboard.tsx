import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';

type Call = {id:string, at:string, turn:number, ms:number|null, family:string, result:string, target?:string};
type Session = {id:string, task:string, budget?:{wallMs:number,testMs:number,writingMs:number}, calls:Call[], summaries?:{tier:string,verdict:string,jobs:number,seconds:number,tree:string,id:string}[], suites:{id:string,host:string,suite:string,result:string,seconds:number}[]};
const reviewed: Record<string,string> = {
  '07d40c4567b5':'WASI libc integration exposed an outdated CMake on uu across the real-world suites. A host prerequisite check would give the same first diagnosis.',
  'a53b82c9ffb0':'After CMake was fixed, Lua and QuickJS exposed the reference build’s setjmp header issue. These integration tests supplied new evidence.',
  '9c92d39866d8':'Operator stopped this run. The diary attributes 36 failing verdicts to termination and undispatched jobs.',
  'd7487060d9c5':'The workbench affected gate covered the full native job set. The coordinator accepted it as final coverage.'
};
const initial:Session[] = JSON.parse(document.getElementById('dataset')!.textContent!);
const minutes = (n:number) => (n/60000).toLocaleString(undefined,{maximumFractionDigits:1});

function Dashboard() {
  const [data,setData]=useState(initial), [query,search]=useState(''), [result,filter]=useState('All outcomes');
  const [page,show]=useState(0), [error,warn]=useState('');
  const all=data.flatMap(s=>s.calls.map(c=>({...c,session:s.id,task:s.task})));
  const rows=all.filter(c=>(result==='All outcomes'||result===c.result) &&
    [c.family,c.task,c.session,c.target,c.id,c.at].join(' ').toLowerCase().includes(query.toLowerCase()));
  const groups=new Map<string,number>();
  for(const c of rows) groups.set(c.family,(groups.get(c.family)||0)+(c.ms||0));
  const observations = data.flatMap(s=>(s.suites||[]).map(o=>({...o,task:s.task,session:s.id})))
    .filter(o=>[o.task,o.suite,o.host,o.result,o.session,o.id].join(' ').toLowerCase().includes(query.toLowerCase()));
  const summaries=data.flatMap(s=>(s.summaries||[]).map(g=>({...g,task:s.task})))
    .filter(g=>[g.task,g.tier,g.verdict,g.tree,g.id].join(' ').toLowerCase().includes(query.toLowerCase()));
  const timed=data.filter(s=>s.budget && [s.task,s.id].join(' ').toLowerCase().includes(query.toLowerCase()));
  const totals=timed.reduce((sum,s)=>({
    wall:sum.wall+s.budget!.wallMs, test:sum.test+s.budget!.testMs, writing:sum.writing+s.budget!.writingMs
  }),{wall:0,test:0,writing:0});
  const histogram=[...groups].sort((a,b)=>b[1]-a[1]);
  const pages=Math.max(1,Math.ceil(rows.length/50));
  return <main><header><h1>Test activity</h1><p>{data.length} transcripts · {all.length.toLocaleString()} classified calls</p></header>
    <section className="controls"><label>Find calls<input type="search" placeholder="Task, suite, target or session" value={query} onChange={e=>{search(e.target.value);show(0)}}/></label>
    <label>Evidence<select value={result} onChange={e=>{filter(e.target.value);show(0)}}>{['All outcomes',...new Set(all.map(c=>c.result))].map(r=><option key={r}>{r}</option>)}</select></label>
    <label>Open analysis JSON<input type="file" accept=".json" onChange={async e=>{try {
      const file=e.target.files?.[0]; if(!file)return;
      const parsed=JSON.parse(await file.text());
      if(!Array.isArray(parsed)||!parsed.every(s=>typeof s.id==='string'&&typeof s.task==='string'&&(s.summaries===undefined||(Array.isArray(s.summaries)&&s.summaries.every(g=>['tier','verdict','tree','id'].every(k=>typeof g[k]==='string')&&Number.isFinite(g.jobs)&&Number.isFinite(g.seconds))))&&Array.isArray(s.suites)&&s.suites.every(o=>['id','host','suite','result'].every(k=>typeof o[k]==='string')&&typeof o.seconds==='number')&&Array.isArray(s.calls)&&s.calls.every((c:Call)=>['id','at','family','result'].every(k=>typeof c[k as keyof Call]==='string')&&(typeof c.ms==='number'||c.ms===null)))) throw Error();
      setData(parsed);show(0);filter('All outcomes');search('');warn('');
    }catch{warn('Choose a dataset exported by analyze.py.')}}}/></label></section>{error&&<p role="alert">{error}</p>}
    <h2>Code-writing estimate</h2>
    <p>Session wall time minus observed time spent exclusively on foreground tests. The remainder includes inference, reading and idle time. Parallel agents contribute separate session minutes.</p>
    {timed.length ? <><p><strong>{minutes(totals.writing)} writing minutes</strong> = {minutes(totals.wall)} wall minutes − {minutes(totals.test)} testing-only minutes across {timed.length} matching transcripts.</p>
    <details><summary>Time by task</summary><table><thead><tr><th>Task</th><th>Wall min</th><th>Testing-only min</th><th>Writing min</th></tr></thead><tbody>
    {timed.map(s=><tr key={s.id}><td>{s.task}<small>{s.id}</small></td><td>{minutes(s.budget!.wallMs)}</td><td>{minutes(s.budget!.testMs)}</td><td>{minutes(s.budget!.writingMs)}</td></tr>)}</tbody></table></details></>:<p>No timing budgets for matching transcripts.</p>}
    <h2>Observed tool minutes</h2><p>Summed call durations can overlap. Source edits measure time inside the edit tool. Background launches measure dispatch time.</p>
    {histogram.map(([k,v])=><div className="bar" key={k}><span>{k}</span><meter min={0} max={histogram[0][1]||1} value={v}/><b>{minutes(v)}</b></div>)}
    <h2>Completed gate summaries</h2><p>{summaries.length} distinct summaries matching search · {minutes(summaries.reduce((n,g)=>n+g.seconds*1000,0))} reported run minutes</p>
    <details><summary>Inspect trees, outcomes and elapsed times</summary><table><thead><tr><th>Task / tree</th><th>Tier</th><th>Verdict</th><th>Jobs</th><th>Minutes</th></tr></thead>
    <tbody>{summaries.map(g=><tr key={g.id+g.tree+g.seconds}><td>{g.task}<small>{g.tree}</small>{reviewed[g.tree] && <p>{reviewed[g.tree]}</p>}</td><td>{g.tier}</td><td>{g.verdict}</td><td>{g.jobs}</td><td>{minutes(g.seconds*1000)}</td></tr>)}</tbody></table></details>
    <details><summary>Gate log evidence · {observations.length} distinct lines matching search</summary>
    <p>Elapsed time is the gate clock when a host reported its verdict. Repeated displays of the same line within a session count once.</p>
    <table><thead><tr><th>Task</th><th>Suite / host</th><th>Verdict</th><th>Elapsed</th></tr></thead><tbody>
    {observations.map((o,i)=><tr key={i}><td><details><summary>{o.task}</summary><code>{o.session} / {o.id}</code></details></td><td>{o.suite} / {o.host}</td><td>{o.result}</td><td>{o.seconds}s</td></tr>)}</tbody></table></details>
    <h2>Call evidence</h2><p>{rows.length.toLocaleString()} matching calls · {rows.filter(c=>c.ms===null).length} without duration</p>
    <nav><button disabled={!page} onClick={()=>show(page-1)}>Previous</button> {page+1} / {pages} <button disabled={page+1>=pages} onClick={()=>show(page+1)}>Next</button></nav>
    <table><thead><tr>{['Task and source','Activity','Outcome evidence','Minutes'].map(x=><th key={x}>{x}</th>)}</tr></thead>
    <tbody>{rows.slice(page*50,(page+1)*50).map(c=><tr key={c.session+c.id}><td><details><summary>{c.task}</summary><code>{c.session}<br/>{c.id}<br/>Turn {c.turn} · {c.at}</code></details></td><td>{c.family}<small>{c.target}</small></td><td>{c.result}</td><td>{c.ms===null?'—':minutes(c.ms)}</td></tr>)}</tbody></table></main>;
}
createRoot(document.getElementById('root')!).render(<Dashboard/>);

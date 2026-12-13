// Half-open UTC millisecond intervals. Session spans supply the denominator and
// clip logs of historical runs read outside their execution window.
export type Span = [number,number];
type Clock = {start:number,end:number,basis?:string};
type Evidence = {span?:Span,calls:{interval?:Clock|null}[],summaries?:{receipt?:Clock}[]};

export function elapsed(sessions:Evidence[], includeNotifications=true, includeReceipts=true) {
  const boundaries = new Map<number,[number,number]>();
  function add(start:number, end:number, axis:0|1) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
    for (const [at,delta] of [[start,1],[end,-1]]) {
      const change = boundaries.get(at) ?? [0,0];
      change[axis] += delta;
      boundaries.set(at,change);
    }
  }
  for (const s of sessions) {
    if (!s.span) continue;
    add(...s.span, 0);
    for (const c of s.calls) if (c.interval && (includeNotifications || c.interval.basis !== "background notification")) add(c.interval.start,c.interval.end,1);
    if (includeReceipts) for (const r of s.summaries ?? []) if (r.receipt) add(r.receipt.start,r.receipt.end,1);
  }
  let active=0, running=0, previous=0, wall=0, test=0;
  for (const [at,[agents,commands]] of [...boundaries].sort((a,b)=>a[0]-b[0])) {
    if (active>0) {
      wall+=at-previous;
      if (running>0) test+=at-previous;
    }
    active+=agents;
    running+=commands;
    previous=at;
  }
  return {wall,test,writing:wall-test};
}

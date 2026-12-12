(() => {
  const v=a.variant("v").function(args.fn), c=a.variant("c").function(args.fn);
  const rows=query=>q.run(query,{maxRows:100000}).rows;
  const data={};
  for(const s of rows(v.sites().select("key","text","slot","feedback"))) {
    if(/Property|Keyed|Call|Construct|Literal|ForIn|TestEqual|Add/.test(s.text))
      data[s.key]={...s,tjs:{},mid:0,turbo:{}};
  }
  for(const [stage,fn] of [["tjs",c],["mid",c],["turbofan",v]]) {
    if(stage==="turbofan"&&!v.compiles().length) continue;
    for(const n of rows(fn.stages(stage).last().nodes().select("site.key","op"))) {
      const r=data[n["site.key"]];
      if(!r) continue;
      if(stage==="mid") r.mid++;
      else {
        const counts=stage==="tjs"?r.tjs:r.turbo;
        counts[n.op]=(counts[n.op]||0)+1;
      }
    }
  }
  return {fn:args.fn,graphs:v.compiles().length,sites:Object.values(data)};
})()

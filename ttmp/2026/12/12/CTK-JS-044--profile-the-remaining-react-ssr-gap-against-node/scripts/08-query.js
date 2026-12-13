(() => {
  const v = a.variant(args.variant).function(args.fn), c = a.variant("c").function(args.fn);
  const read = rows => q.run(rows, {maxRows: 100000}).rows;
  const compiled = v.compiles();
  const stages = v.stages("turbofan");
  const sites = v.sites().where(s => args.offsets.includes(s.offset))
    .join(c.stages("tjs").last().nodes(), {on:"site", as:"tjs"})
    .join(c.final(), {on:"site", as:"mid"})
    .join(c.native(), {on:"site", as:"native"})
    .join(stages.at("V8.TFTypedLowering").nodes(), {on:"site", as:"typed"})
    .join(stages.last().nodes(), {on:"site", as:"late"});
  const ops = ns => ns.map(n => n.op);
  return {
    fn:args.fn, compiles:compiled,
    deopts:read(v.events("deopt").select("compile","site.offset","reason")),
    lastStage:stages.names().slice(-1),
    sites:read(sites.select(s => ({
      site:s.key, line:s.line, text:s.text, feedback:s.feedback,
      typed:ops(s.typed), late:ops(s.late), tjs:ops(s.tjs),
      midCalls:s.mid.filter(n => n.op==="call").map(n => n.label),
      native:s.native.filter(n => n.attrs.calls).map(n => [n.attrs.caller,n.attrs.target,n.attrs.calls,n.attrs.inclusiveIr])
    })))
  };
})()

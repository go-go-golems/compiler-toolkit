(() => {
  const v = a.variant("v").function(args.fn), c = a.variant("c").function(args.fn);
  const sites = v.sites().where(s => args.offsets.includes(s.offset))
    .join(c.stages("tjs").last().nodes(), {on: "site", as: "tjs"})
    .join(c.final(), {on: "site", as: "mid"})
    .join(c.native(), {on: "site", as: "machine"});
  const graphs = v.compiles().length;
  const rows = graphs ? sites.join(v.stages("turbofan").last().nodes(), {on: "site", as: "turbo"}) : sites;
  return q.run(rows.select(s => ({
    site: s.key, text: s.text, feedback: s.feedback,
    turbo: s.turbo ? s.turbo.map(n => n.op) : null,
    tjs: s.tjs.map(n => n.op), mid: s.mid.filter(n => n.op === "call").map(n => n.label),
    native: s.machine.map(n => n.attrs)
  }))).rows;
})()

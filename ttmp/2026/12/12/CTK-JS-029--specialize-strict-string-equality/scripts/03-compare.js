(() => {
  const name = "getChildFormatContext";
  const v = a.variant("v").function(name);
  const before = a.variant("c").function(name);
  const after = a.variant("after").function(name);
  const sites = v.sites().where(s => s.offset === 10 || s.offset === 20)
    .join(before.native(), {on: "site", as: "previous"})
    .join(after.stages("tjs").last().nodes(), {on: "site", as: "tjs"})
    .join(after.final(), {on: "site", as: "mid"})
    .join(after.native(), {on: "site", as: "machine"})
    .join(v.stages("turbofan").last().nodes(), {on: "site", as: "turbo"});
  const arms = q.run(sites.select(s => ({
    site: s.key, feedback: s.feedback, turbo: s.turbo.map(n => n.op),
    tjs: s.tjs.map(n => n.label), mid: s.mid.map(n => n.op),
    before: s.previous.map(n => n.attrs), after: s.machine.map(n => n.attrs)
  }))).rows;
  const callers = [name, "pushStartInstance", "renderElement", "pushAttribute"].map(fn => {
    const f = a.variant("after").function(fn);
    const t = f.stages("tjs").last();
    const selected = f.native().where(n => n.attrs.target === "GenericStrictEqual" && n.attrs.caller === fn + "#direct");
    const rows = q.run(selected.select(n => n.attrs), {maxRows:10000}).rows;
    return {fn, handlers:q.run(t.nodes({op:"catch_branch"}).count()).value, guards:q.run(t.nodes({op:"check_internalized_string"}).count()).value,
      comparisons:q.run(t.nodes({op:"string_identity"}).count()).value,
      remainingCalls:rows.reduce((n,r) => n+r.calls,0), remainingIr:rows.reduce((n,r) => n+r.inclusiveIr,0)};
  });
  return {arms,callers};
})()

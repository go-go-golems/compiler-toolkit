// 03-two-variants.js — one kernel's functions compiled with the static types (variant <k>.static) and with its
// training profile (<k>.profile), compared per bytecode instruction after mid's optimizer: the stage sizes, then each
// instruction whose op count changed, with the op kinds that changed (trace-repl's two-variant recipe,
// apps/js/docs/trace-repl.md §8). FNS and K are set by 03-two-variants.sh before this cell.
const st = a.variant(`${K}.static`), pr = a.variant(`${K}.profile`);
const kindsAt = (v, f, key) => { const n = {}; q.run(v.function(f).stages("mid").last().nodes().where(r => r.site && r.site.key === key).select("op")).rows.forEach(r => { n[r.op] = (n[r.op] ?? 0) + 1; }); return n; };
const result = FNS.map(f => {
  const sizes = v => q.run(v.function(f).stages("mid").select("name", "measures.nodes")).rows.map(s => s.name + " " + s["measures.nodes"]).join(", ");
  const changed = q.run(q.compare(st.function(f).stages("mid").last().nodes(), pr.function(f).stages("mid").last().nodes()).matchOn("site.key")
    .where(r => r["site.key"] && r.left.length !== r.right.length)
    .select(r => ({ key: r["site.key"], text: ((r.left[0] ?? r.right[0] ?? {}).site ?? {}).text, static: r.left.length, profile: r.right.length }))).rows;
  for (const c of changed) {
    const b = kindsAt(st, f, c.key), p = kindsAt(pr, f, c.key);
    c.kinds = Object.keys({ ...b, ...p }).filter(k => b[k] !== p[k]).map(k => `${k}: ${b[k] ?? 0} → ${p[k] ?? 0}`).join(", ");
  }
  return { fn: f, static: sizes(st), profile: sizes(pr), changed };
});
JSON.stringify(result, null, 1)

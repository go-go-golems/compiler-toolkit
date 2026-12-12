// v8c-06-site-join.js — a trace-repl cell (run with `trace-repl eval --arg kernel='"sched"' --arg hot='"Scheduler.schedule"'
// < this file`): per property-access instruction of the functions compiled into the hot function, V8's feedback, what
// TurboFan's last graph keeps there (map checks, map compares, field loads and stores, over every inlined copy), and
// what apps/js keeps there: its tjs ops (with their inline-cache attributes) and the number of mid ops at its last stage.
// TurboFan's nodes of an inlined function have no bytecode site (their origin chain starts in the inlining phase); their
// source position and inlining id name the instruction: the site of the inlined function with that source position.
(() => { const { kernel, hot } = args;
  const v = a.variant(kernel), o = a.variant(kernel + ".ours");
  const F = v.function(hot);
  const comp = F.compiles().at(-1);
  const fns = [hot, ...new Set(comp.inlined)];
  // V8 sites by function and source position
  const sites = {};
  for (const fn of fns) sites[fn] = q.run(v.function(fn).sites().select("key", "offset", "position", "text", "feedback"), { maxRows: 5000 }).rows;
  const siteAt = (fn, pos) => sites[fn].find(s => s.position === pos && /Property|Keyed|Call|Construct|Literal/.test(s.text)) ?? sites[fn].find(s => s.position === pos) ?? null;
  const rows = {};
  const row = (fn, s) => {
    const k = fn + "@" + s.offset;
    return rows[k] ??= { fn, offset: s.offset, text: s.text, feedback: s.feedback, v8: {}, v8copies: new Set(), tjs: [], mid: 0 };
  };
  const last = q.run(F.stages("turbofan").last().nodes().select("id", "op", "label", "attrs.inlining", "attrs.position", "site.function", "site.offset"), { maxRows: 50000 }).rows;
  for (const n of last) {
    if (!/^(CheckMaps|CompareMaps|LoadField|StoreField|LoadElement|StoreElement|Allocate|Call)$/.test(n.op)) continue;
    const fn = n["attrs.inlining"] >= 0 ? comp.inlined[n["attrs.inlining"]] : hot;
    const s = n["site.offset"] !== null && n["attrs.inlining"] < 0 ? sites[hot].find(x => x.offset === n["site.offset"]) : siteAt(fn, n["attrs.position"]);
    if (!s) continue;
    const r = row(fn, s);
    r.v8[n.op] = (r.v8[n.op] ?? 0) + 1;
    r.v8copies.add(n["attrs.inlining"]);
  }
  // ours: the tjs ops and the mid ops (last stage) of the hot function, by site
  const tjs = q.run(o.function(hot).stages("tjs").last().nodes().select("op", "label", "site.function", "site.offset"), { maxRows: 50000 }).rows;
  for (const n of tjs) {
    if (!/^(named_load|named_store|keyed_load|keyed_store|runtime_call|closure_is|call_js|call_direct|construct_js|new_receiver|empty_object|addition_guard)$/.test(n.op) || n["site.function"] === null) continue;
    const s = sites[n["site.function"]]?.find(x => x.offset === n["site.offset"]);
    if (!s) continue;
    row(n["site.function"], s).tjs.push(n.label.replace(/^%\d+ = /, ""));
  }
  const mid = q.run(o.function(hot).stages("mid").last().nodes().select("site.function", "site.offset"), { maxRows: 100000 }).rows;
  for (const n of mid) {
    const k = n["site.function"] + "@" + n["site.offset"];
    if (rows[k]) rows[k].mid++;
  }
  return Object.values(rows).filter(r => /Property|Keyed/.test(r.text)).sort((x, y) => x.fn < y.fn ? -1 : x.fn > y.fn ? 1 : x.offset - y.offset)
    .map(r => ({ site: r.fn + "@" + r.offset, text: r.text.replace(/, \[\d+\]$/, ""), feedback: r.feedback?.replace(/^\w+ /, ""), v8: Object.entries(r.v8).map(([k, n]) => n + " " + k).join(", "), v8copies: r.v8copies.size, ours: r.tjs.length + " × " + [...new Set(r.tjs.map(t => t.replace(/%\d+/g, "%")))].join(" | "), midOps: r.mid }));
})()

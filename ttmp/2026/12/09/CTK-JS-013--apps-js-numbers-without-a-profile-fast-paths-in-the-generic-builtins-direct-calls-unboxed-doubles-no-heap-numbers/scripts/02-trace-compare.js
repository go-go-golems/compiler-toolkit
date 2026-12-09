// 02-trace-compare.js — one function of a trace-repl capture, per instruction with a feedback slot: V8's feedback,
// TurboFan's typed operations in its last graph, and apps/js's code after mid's optimizer in two variants (main and
// this branch): the number of mid ops charged to the instruction and the calls among them.
// trace-repl eval --addr … --session "$sid" --arg v8='"mandel-900"' --arg fn='"point"' --arg left='"mandel-900.main"' --arg right='"mandel-900.branch"' < 02-trace-compare.js
(() => {
  const fn = args.fn;
  const v8 = a.variant(args.v8).function(fn);
  const last = (v) => { const st = q.run(v.stages("mid").select("name"), { maxRows: 100 }).rows.map(r => r.name); return v.stages("mid").at(st[st.length - 1]); };
  const L = a.variant(args.left).function(fn), R = a.variant(args.right).function(fn);
  const ops = (v) => { const m = {}; q.run(last(v).nodes().select("site.key", "op", "label"), { maxRows: 20000 }).rows
    .forEach(r => { const k = r["site.key"]; if (!k) return; (m[k] ??= { n: 0, calls: [] }).n++; if (r.op === "call") m[k].calls.push(r.label.replace(/^(%\d+ = )?call ([\w#]+).*/, "$2")); }); return m; };
  const l = ops(L), r = ops(R);
  const tf = {}; q.run(v8.stages("turbofan").last().nodes({ op: /^(Float64|Int32|Word32|Uint32|Change|Truncate|Checked|Number|Speculative)/ }).select("site.key", "op"), { maxRows: 20000 }).rows
    .forEach(x => { if (x["site.key"]) (tf[x["site.key"]] ??= []).push(x.op); });
  const uniq = (xs) => { const m = {}; (xs ?? []).forEach(x => m[x] = (m[x] ?? 0) + 1); return Object.entries(m).map(([k, n]) => n > 1 ? `${k}×${n}` : k).join(", "); };
  return q.run(v8.sites().where(s => s.slot >= 0 && !/^JumpLoop/.test(s.text)).select(s => ({
    offset: s.offset, text: s.text, feedback: (s.feedback ?? "(none)").replace(/^\w+ /, ""),
    turbofan: uniq(tf[s.key]),
    main: `${l[s.key]?.n ?? 0} ops${l[s.key]?.calls.length ? "; " + uniq(l[s.key].calls) : ""}`,
    branch: `${r[s.key]?.n ?? 0} ops${r[s.key]?.calls.length ? "; " + uniq(r[s.key].calls) : ""}`,
  })), { maxRows: 1000 }).rows;
})()

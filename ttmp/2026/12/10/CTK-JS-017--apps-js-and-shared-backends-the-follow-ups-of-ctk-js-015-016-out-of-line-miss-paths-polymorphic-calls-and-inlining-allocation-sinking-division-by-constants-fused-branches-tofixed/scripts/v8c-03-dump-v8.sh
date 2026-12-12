#!/bin/bash
# v8c-03-dump-v8.sh OUT_DIR — after v8c-01-capture.sh OUT_DIR: serve each capture and dump, for the hot function V8
# compiled (sched: Scheduler.schedule, props: run, nbody: advance), what analysis/01 reads: the variant's compile,
# deopt, ic and map events; every node of TurboFan's graph after the phases that matter (inlining, loop peeling, load
# elimination, escape analysis, the last); per-phase op histograms; the schedule and the disassembly. One JSON file per
# query in OUT_DIR/dump/; v8c-04-annotate.mjs reads them.
set -euo pipefail
out=${1:?OUT_DIR}; out=$(cd "$out" && pwd); mkdir -p "$out/dump"; cd "$out"
export PATH=$HOME/go/bin:$PATH
port=3951
for kf in sched:Scheduler.schedule props:run nbody:advance; do
  k=${kf%%:*}; f=${kf#*:}
  trace-repl serve --archive "cap-$k" --addr 127.0.0.1:$port > "serve-dump-$k.log" 2>&1 & pid=$!
  sleep 2
  sid=$(trace-repl open --addr 127.0.0.1:$port)
  e() { trace-repl eval --addr 127.0.0.1:$port --session "$sid" --code "$1" > "dump/$k.$2.json"; }
  e "const v=a.variant(\"$k\"), F=v.function(\"$f\"); ({describe: v.describe(), compiles: F.compiles(), events: q.run(v.events(\"compile\").select(\"function\",\"type\",\"compile\",\"osr\",\"reason\",\"took\"),{maxRows:500}).rows, deopts: q.run(v.events(\"deopt\").select(\"function\",\"compile\",\"type\",\"site.function\",\"site.offset\",\"site.text\",\"reason\",\"feedbackAtCompile\"),{maxRows:500}).rows, tiers: v.functions().map(n=>({n, tiers: v.function(n).describe().codes.map(c=>c.kind+\" \"+c.size).join(\" > \"), bytecode: v.function(n).describe().bytecodeLength}))})" meta
  e "q.run(v.events(\"ic\").select(\"type\",\"site.function\",\"site.offset\",\"site.text\",\"fromState\",\"toState\",\"map\",\"key\"),{maxRows:5000}).rows" ics
  e "q.run(v.events(\"map\").select(\"type\",\"function\",\"site.offset\",\"from\",\"to\",\"name\"),{maxRows:5000}).rows" maps
  e "v.functions().flatMap(n=>q.run(v.function(n).sites().select(\"key\",\"offset\",\"text\",\"feedback\"),{maxRows:5000}).rows.filter(r=>r.feedback).map(r=>({fn:n,...r})))" feedback
  e "F.stages(\"turbofan\").names().map(n=>{const rows=q.run(F.stages(\"turbofan\").at(n).nodes().select(\"op\"),{maxRows:50000}).rows; const h={}; for (const r of rows) h[r.op]=(h[r.op]||0)+1; return {stage:n, nodes:rows.length, ops:h}})" phases
  for st in V8.TFInlining V8.TFLoopPeeling V8.TFLoadElimination V8.TFEscapeAnalysis V8.TFSimplifiedLowering V8.TFEarlyOptimization; do
    e "q.run(F.stages(\"turbofan\").at(\"$st\").nodes().select(\"id\",\"op\",\"label\",\"inputs\",\"attrs.inlining\",\"attrs.position\",\"site.function\",\"site.offset\",\"site.text\"),{maxRows:50000}).rows" "nodes.$st"
  done
  e "F.stages(\"turboshaft\").names().map(n=>{const rows=q.run(F.stages(\"turboshaft\").at(n).nodes().select(\"op\"),{maxRows:50000}).rows; const h={}; for (const r of rows) h[r.op]=(h[r.op]||0)+1; return {stage:n, nodes:rows.length, ops:h}})" tsphases
  e "q.run(F.stages(\"turboshaft\").last().nodes().select(\"id\",\"op\",\"label\",\"inputs\",\"site.function\",\"site.offset\",\"site.text\"),{maxRows:50000}).rows" ts-last
  e "q.run(F.stages(\"codegen\").at(\"schedule\").text()).text" schedule
  e "q.run(F.stages(\"codegen\").last().text()).text" disasm
  kill $pid; wait $pid 2>/dev/null || true
  port=$((port + 10))
  echo "$k: $(ls dump/$k.* | wc -l) files"
done

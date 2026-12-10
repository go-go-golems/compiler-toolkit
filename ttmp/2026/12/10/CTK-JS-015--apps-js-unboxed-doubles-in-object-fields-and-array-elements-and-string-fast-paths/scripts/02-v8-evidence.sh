#!/bin/bash
# 02-v8-evidence.sh OUT_DIR — capture five kernels under node 22.23.5 with trace-repl and print what V8 did with them:
# TurboFan's ops in nbody's advance, arrays' sieve and sums, strbuild's build and numstr's run; Body's map events;
# strsearch's tiers. Needs trace-repl on PATH and node 22.23.5 where trace-repl looks for it (docs/trace-repl.md §2).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); bench=$(git -C "$here" rev-parse --show-toplevel)/apps/js/bench
out=${1:?OUT_DIR}; mkdir -p "$out"; cd "$out"
port=3811
q() { local sid; sid=$(trace-repl open --addr 127.0.0.1:$1); trace-repl eval --addr 127.0.0.1:$1 --session "$sid" --code "$2"; echo; }
hist='const rows=q.run(last.nodes(),{maxRows:20000}).rows; const h={}; for (const r of rows) h[r.op]=(h[r.op]||0)+1; return Object.entries(h).filter(([k])=>!/StateValues|FrameState|Checkpoint|EffectPhi|^If|Merge|Branch|Constant|Parameter|Start|End|Terminate|Loop|Phi|Return|TypeGuard/.test(k)).sort((x,y)=>y[1]-x[1]).map(([k,n])=>n+" "+k).join(", ")'
fields='const rows=q.run(last.nodes({op:/^(StoreField|LoadField|CheckMaps|Allocate|LoadElement|StoreElement)/}).select("op","label","site.offset"),{maxRows:500}).rows; const h={}; for (const r of rows){const k=r["site.offset"]+" "+r.label; h[k]=(h[k]||0)+1;} return Object.entries(h).map(([k,n])=>n+"x "+k)'
for kn in nbody:2000 arrays:20 strsearch:2500 strbuild:300 numstr:5000; do
  k=${kn%%:*}; n=${kn##*:}
  (echo "const N = $n;"; cat "$bench/$k.js") > "$k-$n.js"
  [ -d "cap-$k" ] || trace-repl capture "$k-$n.js" --variant "$k" --keep program -o "cap-$k" > "cap-$k.log" 2>&1
  trace-repl serve --archive "cap-$k" --addr 127.0.0.1:$port > "serve-$k.log" 2>&1 & pid=$!
  sleep 2
  echo "== $k (N = $n)"
  q $port "const v=a.variant(\"$k\"); q.run(v.events(\"compile\").select(\"function\",\"type\",\"osr\")).rows.filter(r=>r.type===\"compile\")"
  case $k in
    nbody)
      q $port "const last=a.variant(\"nbody\").function(\"advance\").stages(\"turbofan\").last(); (()=>{$hist})()"
      q $port "const last=a.variant(\"nbody\").function(\"advance\").stages(\"turbofan\").last(); (()=>{$fields})()"
      q $port 'const rows=q.run(a.variant("nbody").events("map").select("type","function","site.offset","name"),{maxRows:2000}).rows; rows.filter(r=>r.function==="Body").map(r=>r.type+(r.name?" "+r.name:"")+"@"+r["site.offset"]).join(", ")' ;;
    arrays)
      for fn in sieve sums; do q $port "const last=a.variant(\"arrays\").function(\"$fn\").stages(\"turbofan\").last(); (()=>{$fields})()"; done ;;
    strsearch)
      q $port 'q.run(a.variant("strsearch").events("tier").select("function","type"),{maxRows:50}).rows.map(r=>r.function+" "+r.type).join(", ")' ;;
    strbuild)
      for fn in build hash; do q $port "const last=a.variant(\"strbuild\").function(\"$fn\").stages(\"turbofan\").last(); \"$fn: \"+(()=>{$hist})()"; done ;;
    numstr)
      for fn in run digits; do q $port "const last=a.variant(\"numstr\").function(\"$fn\").stages(\"turbofan\").last(); \"$fn: \"+(()=>{$hist})()"; done ;;
  esac
  kill $pid; wait $pid 2>/dev/null || true
  port=$((port + 10))
done

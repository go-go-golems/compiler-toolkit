#!/usr/bin/env bash
# 16-ko-time.sh — time the kernel builds of 13-ko-kernels.py that matter (CTK-014) on uu's reserved core: native clang
# -O2, the vectorizers knocked out (≈ native-novec), clang's wasm32 on our backend (base), ctk-c's on our backend, and
# the knockouts with the largest instruction-count effect, each with apps/wasm's bench driver (bench-native: R timed
# calls of bench_run(n) at the benchmark's full n after W warm-ups, the median). One 19-uu-timed.sh run per repetition.
# Run on uu from the root of a synced worktree:
#   bash SCRIPTS/16-ko-time.sh KO_WORK OUT_STEM [REPS] [RUNS]     → OUT_STEM-<rep>.jsonl, OUT_STEM.json, Markdown
#   ENGINES="name=variant/engine …" overrides the list below.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../../../.." && pwd)
ko=$(cd "${1:?KO_WORK}" && pwd); stem=${2:?OUT_STEM}; reps=${3:-3}; runs=${4:-5}
ENGINES=${ENGINES:-"native=clang/native novec=vectorize/native ours=base/ours ctkc=ctkc/ours ctkc-ic=ctkc-ic/ours ko-inline=inline/ours ko-loop-rotate=loop-rotate/ours ko-unroll-all=unroll-all/ours ko-tailcallelim=tailcallelim/ours ko-indvars=indvars/ours ko-jump-threading=jump-threading/ours ko-loop-all=loop-all/ours ko-instcombine=instcombine/ours nko-inline=inline/native nko-unroll-all=unroll-all/native nko-loop-all=loop-all/native"}
KERNELS="fib:1000:i32 sieve:32:i32 matmul:140:i32 nbody:11000000:i32 mandelbrot:96:i32 fannkuch:30:i32 sha256:7500:i32 chacha20:22000:i32 crc32:17000:i32 quicksort:34:i32 xorshift64:200000000:i64 jacobi2d:2250:i32 binary_trees:10:i32"
drv=$ko/bench-native
[ -x "$drv" ] || clang-18 -O2 -o "$drv" "$repo/apps/wasm/bench/driver/native.c"
case "${5:-}" in
--inner) # inside 19-uu-timed.sh: --inner writes OUT
  out=$stem; : > "$out"
  for e in $ENGINES; do
    name=${e%%=*}; dir=$ko/${e#*=}
    for k in $KERNELS; do
      IFS=: read -r b n r <<< "$k"
      "$drv" "$dir/$b.so" "$n" --runs "$runs" --warmup 1 --result "$r" --name "$b" --engine "$name" >> "$out"
    done
  done
  exit 0 ;;
esac
mkdir -p "$(dirname "$stem")"
for i in $(seq 1 "$reps"); do
  echo "== repetition $i of $reps, $(date +%T)"
  bash "$HOME/ctk-uu/scripts/19-uu-timed.sh" "$stem-$i" env ENGINES="$ENGINES" bash "$0" "$ko" "$stem-$i.jsonl" "$reps" "$runs" --inner
done
python3 -I - "$stem" "$reps" <<'EOF'
import json, math, statistics, sys
stem, reps = sys.argv[1], int(sys.argv[2])
t = {}
for i in range(1, reps + 1):
    for line in open(f'{stem}-{i}.jsonl'):
        j = json.loads(line); t.setdefault((j['name'], j['engine']), []).append(j['median_ns'] / 1e6)
        t.setdefault(('checksum', j['name'], j['engine']), set()).add(j['checksum'])
bench = list(dict.fromkeys(k[0] for k in t if k[0] != 'checksum'))
eng = list(dict.fromkeys(k[1] for k in t if k[0] != 'checksum'))
bad = [f'{b}/{e}' for b in bench for e in eng if len(t[('checksum', b, e)] | t[('checksum', b, 'native')]) != 1]
res = {'what': 'ms per bench_run(n), median over repetitions of the driver median; spread = (max-min)/median over repetitions',
       'checksumMismatches': bad, 'ms': {}, 'spread': {}, 'ratioToNative': {}, 'ratioToOurs': {}}
for b in bench:
    for e in eng:
        xs = t[(b, e)]; m = statistics.median(xs)
        res['ms'].setdefault(b, {})[e] = round(m, 2); res['spread'].setdefault(b, {})[e] = round((max(xs) - min(xs)) / m, 3)
for b in bench:
    for e in eng:
        res['ratioToNative'].setdefault(b, {})[e] = round(res['ms'][b][e] / res['ms'][b]['native'], 3)
        res['ratioToOurs'].setdefault(b, {})[e] = round(res['ms'][b][e] / res['ms'][b]['ours'], 3)
geo = lambda e, key: math.exp(sum(math.log(res[key][b][e]) for b in bench) / len(bench))
res['geomeanToNative'] = {e: round(geo(e, 'ratioToNative'), 3) for e in eng}
res['geomeanToOurs'] = {e: round(geo(e, 'ratioToOurs'), 3) for e in eng}
json.dump(res, open(stem + '.json', 'w'), indent=1)
print(f'checksum mismatches: {bad}')
for key in ('ratioToNative', 'ratioToOurs'):
    print(f'\n### time relative to {key[7:]} (median of {reps} repetitions; spread in {stem}.json)\n')
    print('| benchmark | ' + ' | '.join(eng) + ' |'); print('|---|' + '---:|' * len(eng))
    for b in bench: print(f'| {b} | ' + ' | '.join(f'{res[key][b][e]:.2f}' for e in eng) + ' |')
    print('| **geomean** | ' + ' | '.join(f'**{res["geomeanTo" + key[7:]][e]:.3f}**' for e in eng) + ' |')
EOF

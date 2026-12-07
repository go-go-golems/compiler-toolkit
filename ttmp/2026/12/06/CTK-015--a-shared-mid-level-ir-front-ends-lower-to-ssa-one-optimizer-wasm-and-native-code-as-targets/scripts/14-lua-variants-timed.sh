#!/usr/bin/env bash
# 14-lua-variants-timed.sh — the variants of ctk-c's Lua that 08-goto-heavy.ts writes (ctkc: ctk-c's module; rt: it
# round-tripped through mid; thread: its dispatch jump-threaded on mid, the shape C → mid will give; ref: clang's),
# each run on the four Lua benchmark scripts of apps/c/realworld/lua/bench (default sizes), natively with ctk-c's WASI
# host. Run on uu from a synced copy, under tools/uu/timed.sh (one timed command: the lock, CPU 15, the interference
# record); the variants are compiled before, untimed.
#   tools/uu/sync.sh NAME bash ttmp/…/scripts/14-lua-variants-timed.sh VARIANTS_DIR OUT_STEM [ROUNDS]
# VARIANTS_DIR holds ctkc.wasm, rt.wasm, thread.wasm, ref.wasm (08's --out); OUT_STEM.txt gets one line per run:
# variant script round seconds, and the program's last output line (checked against the ctkc variant's).
set -euo pipefail
dir=${1:?usage: $0 VARIANTS_DIR OUT_STEM [ROUNDS]}; stem=${2:?usage: $0 VARIANTS_DIR OUT_STEM [ROUNDS]}; rounds=${3:-3}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../../../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
n="node --conditions=ctk-source --stack-size=4000"
declare -A so
host=
for v in ctkc rt thread ref; do
  read -r host so[$v] < <($n "$here/10-run-wasi.ts" "$dir/$v.wasm" --work "$work" --compile-only | tail -1)
done
bench="$repo/apps/c/realworld/lua/bench"
cat > "$work/run.sh" <<RUN
#!/usr/bin/env bash
set -euo pipefail
for r in \$(seq 1 $rounds); do
  for s in fib spectral tables strings; do
    for v in ctkc rt thread ref; do
      case \$v in ctkc) o=${so[ctkc]};; rt) o=${so[rt]};; thread) o=${so[thread]};; ref) o=${so[ref]};; esac
      t0=\$(date +%s.%N)
      out=\$($host --dir $bench \$o lua \$s.lua | tail -1)
      t1=\$(date +%s.%N)
      echo "\$v \$s \$r \$(awk "BEGIN{printf \\"%.3f\\", \$t1 - \$t0}") \$out"
    done
  done
done
RUN
chmod +x "$work/run.sh"
bash "$repo/tools/uu/timed.sh" "$stem" bash -c "'$work/run.sh' > '$stem.txt'"
cat "$stem.txt"

#!/usr/bin/env bash
# 20-reproduce.sh — CTK-024, MicroPython on ctk-c, from the download to the report:
#
#   1. fetch, generate and build with ctk-c, and run the harness's runs natively (apps/c/realworld: the rung as the
#      gate runs it): $WORK/report.md, $WORK/records.json
#   2. the same port built natively by gcc -O2 with upstream's Makefile machinery (the reference): $NAT/gcc
#   3. a ctk-c build without -fgc-roots under the GC stress (the evidence that the stress test fails without the pass)
#   4. upstream's run-tests.py on the .exp tests, for gcc, ctk-c, ctk-c under the GC stress, and the same without
#      -fgc-roots: $NAT/work/<build>-run.txt
#   5. the counts and every failure's class: $WORK/oracle.md (13-classify.py)
#
#   ttmp/…/CTK-024…/scripts/20-reproduce.sh            (from anywhere; needs node, gcc, make, python3, curl)
#   WORK=DIR  the harness's work directory (default apps/c/out/realworld-ctk024)
#
# Downloads are untrusted data until vetted: the harness reads and compiles the release and never runs it natively;
# the native build and run-tests.py are the vetted release's own (the user, 2026-12-06), run with python3 -I, in
# their own directories under $CTK_THIRD_PARTY. Nothing is installed.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../../../.." && pwd)
tp=${CTK_THIRD_PARTY:-$(cd "$repo/.." && pwd)/_third_party}
work=${WORK:-$repo/apps/c/out/realworld-ctk024}
nat=$tp/native-micropython-1.29.0
mp=$tp/micropython-1.29.0/micropython-1.29.0
n="node --conditions=ctk-source --stack-size=4000"
mkdir -p "$work" "$nat/work"
cd "$repo/apps/c"

echo "== 1. ctk-c: fetch, genhdr, build, the harness's runs (native)"
$n realworld/realworld.ts all micropython --work "$work" --json "$work/records.json" > "$work/report.md"
grep '^| MicroPython |' "$work/report.md" | head -1

echo "== 2. gcc -O2, natively (the reference)"
make -s -C realworld/micropython/port -j4 MPTOP="$mp" BUILD="$nat/gcc" PYTHON="python3 -I" CC=gcc \
  MICROPY_VFS_FAT=1 MICROPY_VFS_LFS1=1 MICROPY_VFS_LFS2=1 > "$nat/gcc-build.txt" 2>&1
ls -l "$nat/gcc/micropython"

echo "== 3. ctk-c without -fgc-roots, under the GC stress (expected to fail)"
var=$work/noroots-manifests/micropython
mkdir -p "$var"
for f in port bench nothrow tests genhdr.ts; do ln -sfn "$repo/apps/c/realworld/micropython/$f" "$var/$f"; done
python3 -I - "$repo/apps/c/realworld/micropython/manifest.json" "$var/manifest.json" <<'PY'
import json, sys
m = json.load(open(sys.argv[1]))
m["flags"] = [f for f in m.get("flags", []) if not f.startswith("-fgc-roots")]
m["programs"] = [p for p in m["programs"] if p["name"] == "micropython-gcstress"]
json.dump(m, open(sys.argv[2], "w"), indent=1)
PY
$n realworld/realworld.ts run micropython --manifests "$work/noroots-manifests" --work "$work/noroots" --no-reference > /dev/null 2>&1 || true

echo "== 4. upstream's run-tests.py"
tests=$(cd "$mp/tests" && for d in basics micropython misc extmod float import io stress unicode cmdline; do find "$d" -name '*.py.exp'; done | sed 's/\.exp$//' | sort)
host=$repo/apps/c/out/native/ctkc-wasi
rt() { # NAME MICROPYTHON [CTKC_SO]
  rm -rf "${nat:?}/work/${1:?}-results"
  CTKC_HOST=$host CTKC_SO=${3:-} MICROPY_MICROPYTHON=$2 timeout 3600 \
    python3 -I "$here/10-run-tests.py" "$mp/tests" -j4 -r "$nat/work/$1-results" $tests > "$nat/work/$1-run.txt" 2>&1 || true
  echo "$1: $(grep -E '^[0-9]+ tests (passed|failed)' "$nat/work/$1-run.txt" | cut -c1-24 | tr '\n' ' ')"
}
rt gcc "$nat/gcc/micropython"
rt ctkc "$here/11-ctkc-micropython.sh" "$work/micropython/micropython/ctkc.so"
rt ctkc-gcstress "$here/11-ctkc-micropython.sh" "$work/micropython/micropython-gcstress/ctkc.so"
rt ctkc-gcstress-noroots "$here/11-ctkc-micropython.sh" "$work/noroots/micropython/micropython-gcstress/ctkc.so"
tail -2 "$nat/work/ctkc-gcstress-noroots-run.txt"

echo "== 5. the counts and the failures' classes"
python3 -I "$here/13-classify.py" "$nat/work/gcc-run.txt" ctk-c="$nat/work/ctkc-run.txt" \
  "ctk-c, a collection per allocation"="$nat/work/ctkc-gcstress-run.txt" > "$work/oracle.md"
head -5 "$work/oracle.md"
grep '^unexplained' "$work/oracle.md"
echo "reports: $work/report.md $work/oracle.md"

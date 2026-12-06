#!/usr/bin/env bash
# 27-pr5-review-gates-uu.sh — CTK-006: the gates for PR #5's review fixes, run on uu.local (diary 11, PR 5 review fixes).
# Syncs this worktree to uu as ~/ctk-uu/NAME with CTK-011's 17-uu.sh, runs its 18-uu-gates.sh there (npm ci, npm test of
# every workspace in both modes, the spec suites v1 and v2 on interp, native, native --checked, rv32 and rv32-emu),
# then CTK-008's c-testsuite and GCC torture on interp, native and rv32emu, 4 jobs each, the two at once (8 jobs: uu is
# shared). Use 17-uu.sh from the coordinator's worktree (realworld; 8c3341b or later, which syncs the tickets' scripts
# too); the extra rsync of CTK-008's scripts below is for a CORPORA_ONLY run on an older copy. Logs on uu in
# ~/ctk-uu/gates/NAME/ (18's) and ~/ctk-uu/gates/NAME-c/ (c-testsuite, torture).
#   ttmp/.../scripts/27-pr5-review-gates-uu.sh [NAME]        (from the worktree's root; NAME defaults to pr5)
#   CORPORA_ONLY=1 …                                          c-testsuite and torture only, on the copy already there
# uu's env sets CTK_NO_TIMING_WAIT=1 (timed runs have reserved CPUs there, CTK-011 19-uu-timed.sh), but this branch's
# 11-corpus.ts predates the two lines that honour it (CTK-011's QuickJS agent added them on its branch), so its
# waitForQuietMachine blocks while any timed run is going on uu; the same two lines are put into the uu copy only.
set -uo pipefail
name=${1:-pr5}
wt=$(pwd)
uus=$(ls -d /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/realworld/ttmp/2026/12/06/CTK-011--*/scripts)
c8=$(ls -d ttmp/2026/12/05/CTK-008--*/scripts)
UU=${UU:-manuel@uu.local}
# an absolute path: 17-uu.sh quotes its arguments, so a ~ would reach uu unexpanded (uu's home is the same path)
if [ -z "${CORPORA_ONLY:-}" ]; then
  JOBS=8 "$uus/17-uu.sh" "$wt" "$name" bash /home/manuel/ctk-uu/scripts/18-uu-gates.sh "$name"; g=$?
  echo "18-uu-gates exit $g"
fi
ssh -o BatchMode=yes "$UU" "mkdir -p ~/ctk-uu/$name/$c8"
rsync -a "$c8/" "$UU:ctk-uu/$name/$c8/"
ssh -o BatchMode=yes "$UU" "f=~/ctk-uu/$name/$c8/11-corpus.ts; grep -q CTK_NO_TIMING_WAIT \$f || sed -i \"/^export async function waitForQuietMachine/a\\  if (process.env['CTK_NO_TIMING_WAIT']) return; // uu: timed runs have CPUs of their own\" \$f; grep -n CTK_NO_TIMING_WAIT \$f"
tp='$CTK_THIRD_PARTY'
N='node --conditions=ctk-source --stack-size=4000'
NO_SYNC=1 "$uus/17-uu.sh" "$wt" "$name" bash -c "
  out=~/ctk-uu/gates/$name-c; rm -rf \$out; mkdir -p \$out
  $N $c8/12-c-testsuite.ts --engines interp,native,rv32emu --jobs 4 --dir $tp/c-testsuite/tests/single-exec --work \$out/ct-work --out \$out/ctsuite.json > \$out/ctsuite.log 2>&1 & a=\$!
  $N $c8/13-gcc-torture.ts --engines interp,native,rv32emu --jobs 4 --dir $tp/gcc-torture/gcc/testsuite/gcc.c-torture/execute --work \$out/gt-work --out \$out/torture.json > \$out/torture.log 2>&1 & b=\$!
  wait \$a; echo \"c-testsuite exit \$?:\"; tail -6 \$out/ctsuite.log
  wait \$b; echo \"torture exit \$?:\"; tail -12 \$out/torture.log
"

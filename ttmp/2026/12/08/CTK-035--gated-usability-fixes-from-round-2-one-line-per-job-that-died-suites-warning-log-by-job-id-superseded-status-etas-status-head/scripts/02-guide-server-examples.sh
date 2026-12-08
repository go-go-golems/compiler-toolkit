#!/usr/bin/env bash
# 02-guide-server-examples.sh — the user guide's toy repository (CTK-034's scripts/01-toy-repository.sh) with a gated
# server of its own on this machine, and the commands whose output tools/gate/docs/user-guide.md and docs/cli.md show
# for the estimates, a superseded request, a job that dies before reporting, `log JOB` and `status --head`.
#
#   scripts/02-guide-server-examples.sh OUT_DIR [PARTS]   OUT_DIR must not exist; needs `ssh localhost` (the upload
#                                                         is rsync over ssh); PARTS: which of 1, 2, 3 (default 123);
#                                                         about three minutes for all
#
# The server is this worktree's gate (the toy's vendor/gate copy), started directly (node src/server.ts) on a socket in
# OUT_DIR; clients reach it with CTK_GATED_SOCKET. Two `.local` scripts (git-ignored: the toy's tree is unchanged)
# declare it, with ssh to localhost and ttmp/ inert, and, for the first part, make test/b's runner take 70 s. Every
# command's output goes to OUT_DIR/out/NN-name.txt, the command first.
set -euo pipefail
out=${1:?usage: 02-guide-server-examples.sh OUT_DIR [PARTS]}
parts=${2:-123}
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
[ -e "$out" ] && { echo "$out exists" >&2; exit 2; }
mkdir -p "$out/out"
out=$(cd "$out" && pwd)
toy=$out/toy
sock=$out/gated.sock
"$(ls "$repo"/ttmp/2026/12/08/CTK-034--*/scripts/01-toy-repository.sh)" "$toy" "$repo/tools/gate" >/dev/null

cat > "$toy/.gate.d/02-server.local.mjs" <<JS
// 02-server.local.mjs — a server of the toy's own, on this machine (reached by ssh to localhost for uploads)
export default g => {
  g.host.replace('here', h => ({ ...h, ssh: 'localhost' }));
  g.server({ host: 'here', hosts: ['here'], sshHosts: [], dir: '$out/server', socket: '$sock', dashboard: false });
  g.inert(['ttmp/']);
};
JS
cat > "$toy/.gate.d/15-slow-b.local.mjs" <<'JS'
// 15-slow-b.local.mjs — test/b's runner takes 70 s, configured as a minute and a half
export default g => {
  g.suite.replace('test/b', s => ({ ...s, argv: ['sh', '-c', 'sleep 70 && node run.mjs'], minutes: 1.5, timeout: 5 }));
};
JS

n=0
G() { # NAME ARGS…: a gate command in the toy, its output (stdout and stderr) to out/NN-NAME.txt and to this terminal
  local name=$1
  shift
  n=$((n + 1))
  local f
  f=$out/out/$(printf %02d $n)-$name.txt
  echo "\$ node vendor/gate/bin/gate.ts $*" > "$f"
  (cd "$toy" && CTK_GATED_SOCKET=$sock node vendor/gate/bin/gate.ts "$@" >> "$f" 2>&1; echo "(exit $?)" >> "$f") || true
  cat "$f"
}
server() { # STATE: start the server with a fresh state directory
  (cd "$toy" && node --input-type=module -e "
    import { loadConfig } from '$toy/vendor/gate/load.ts';
    import { deployment } from '$toy/vendor/gate/src/deploy.ts';
    const c = await loadConfig('$toy');
    process.stdout.write(JSON.stringify(deployment(c, 'vendor/gate')));
  " > "$out/deploy.json")
  rm -f "$sock"
  node "$toy/vendor/gate/src/server.ts" --socket "$sock" --state "$out/$1" --deploy "$out/deploy.json" >> "$out/server.log" 2>&1 &
  echo $! > "$out/server.pid"
  for _ in $(seq 100); do [ -S "$sock" ] && break; sleep 0.1; done
  sleep 1 # the executor's hello
}
stop() { kill "$(cat "$out/server.pid")" 2>/dev/null || true; sleep 1; }
trap stop EXIT

# part 1: a slow test/b; a request superseded by the next; wait's progress line; status --head
if [[ $parts == *1* ]]; then
server state-1
G plan plan test --base main --changed b/src/answer.txt
G submit-first test --base main --changed b/src/answer.txt --detach
first=$(grep -xE 'r[0-9]+' "$out"/out/*-submit-first.txt | tail -1)
printf '42\n\n' > "$toy/b/src/answer.txt"
G submit-second test --base main --detach
second=$(grep -xE 'r[0-9]+' "$out"/out/*-submit-second.txt | tail -1)
G explain-running explain "$second"
G status-superseded status "$first"
G wait-superseded wait "$first"
G ledger-superseded ledger "$first"
G explain-superseded explain "$first"
G wait-progress wait "$second"
G status-head status --head
mkdir -p "$toy/ttmp" && echo 'notes after the test' > "$toy/ttmp/notes.md"
G status-head-after-notes status --head
rm -rf "$toy/ttmp" "$toy/.gate.d/15-slow-b.local.mjs"
git -C "$toy" checkout -q b/src/answer.txt
stop
fi
rm -f "$toy/.gate.d/15-slow-b.local.mjs"

# part 2: a runner that dies before its first line; log JOB; then the next run, measured
if [[ $parts == *2* ]]; then
server state-2
python3 - "$toy/a/run.mjs" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
s = s.replace("else {\n", "else {\n  const parts = process.env.TOY_PARTS.split(','); // a setting this runner expects\n", 1)
open(p, 'w').write(s)
PY
G test-dead test --base main
job=$(grep -oE '\[j[0-9]+\] npm run gate -- log r[0-9]+ --job j[0-9]+' "$out"/out/*-test-dead.txt | head -1 | sed -E 's/^\[(j[0-9]+)\].*/\1/')
request=$(grep -oE 'npm run gate -- log r[0-9]+ --job' "$out"/out/*-test-dead.txt | head -1 | grep -oE 'r[0-9]+')
G log-job log "$job"
G ledger-dead ledger "$request"
git -C "$toy" checkout -q a/run.mjs
printf '42\n\n' > "$toy/a/src/answer.txt"
G test-measured test --base main
git -C "$toy" checkout -q a/src/answer.txt
stop
fi

# part 3: a suite run whole (no lister) whose runner dies before it writes a record
if [[ $parts == *3* ]]; then
server state-3
cat > "$toy/.gate.d/15-a-whole.local.mjs" <<'JS'
// 15-a-whole.local.mjs — test/a has no lister: it runs whole, one item
export default g => {
  g.suite.replace('test/a', s => ({ ...s, list: undefined }));
};
JS
python3 - "$toy/a/run.mjs" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
s = s.replace("else {\n", "else {\n  const parts = process.env.TOY_PARTS.split(','); // a setting this runner expects\n", 1)
open(p, 'w').write(s)
PY
G test-dead-whole test --base main
git -C "$toy" checkout -q a/run.mjs
rm -f "$toy/.gate.d/15-a-whole.local.mjs"
stop
fi

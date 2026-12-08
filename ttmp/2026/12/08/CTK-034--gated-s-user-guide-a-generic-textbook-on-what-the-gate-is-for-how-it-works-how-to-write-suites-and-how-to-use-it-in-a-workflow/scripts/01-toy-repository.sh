#!/usr/bin/env bash
# 01-toy-repository.sh — the toy repository of tools/gate/docs/user-guide.md (chapters 2, 3, 5, 12): two workspaces, a
# and b (b depends on a), a runner that writes ctk-records/2 lines, a .gate.d/ of three scripts and a helper imported
# as #gate/lib.ts, and a copy of the gate at vendor/gate. The files are the ones the guide shows.
#
#   scripts/01-toy-repository.sh DIR [GATE]     DIR must not exist; GATE defaults to this repository's tools/gate
#
# Then, in DIR:  node vendor/gate/bin/gate.ts config | plan test --base main --changed a/src/answer.txt | test --here --base main
set -euo pipefail

dir=${1:?usage: 01-toy-repository.sh DIR [GATE]}
here=$(cd "$(dirname "$0")" && pwd)
gate=${2:-$(git -C "$here" rev-parse --show-toplevel)/tools/gate}
[ -e "$dir" ] && { echo "$dir exists" >&2; exit 2; }
mkdir -p "$dir"
dir=$(cd "$dir" && pwd)
arch=$([ "$(uname -m)" = aarch64 ] && echo arm64 || echo x64)

w() { mkdir -p "$(dirname "$dir/$1")"; cat > "$dir/$1"; }

w package.json <<'EOF'
{ "name": "toy", "private": true, "type": "module", "workspaces": ["a", "b"], "imports": { "#gate/*": "./.gate.d/*" } }
EOF
w package-lock.json <<'EOF'
{"name":"toy","lockfileVersion":3,"requires":true,"packages":{"":{"name":"toy","workspaces":["a","b"]},"a":{"name":"a"},"b":{"name":"b","dependencies":{"a":"*"}},"node_modules/a":{"resolved":"a","link":true},"node_modules/b":{"resolved":"b","link":true}}}
EOF
w .gitignore <<'EOF'
node_modules/
.gate.d/*.local.*
EOF
for ws in a b; do
  if [ $ws = b ]; then echo '{ "name": "b", "dependencies": { "a": "*" } }'; else echo '{ "name": "a" }'; fi | w $ws/package.json
  echo 42 | w $ws/src/answer.txt
  w $ws/run.mjs <<'EOF'
// run.mjs — `list` prints the items; otherwise run the items GATED_ITEMS names (all of them without it) and append
// one ctk-records/2 line per item to GATED_RESULTS. An item passes when src/answer.txt says 42.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
const items = ['one', 'two', 'three'];
if (process.argv[2] === 'list') for (const i of items) console.log(i);
else {
  const f = process.env.GATED_ITEMS;
  const run = f && existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : items;
  const answer = readFileSync(new URL('./src/answer.txt', import.meta.url), 'utf8').trim();
  for (const item of run) {
    const line = { schema: 'ctk-records/2', item, key: 'k', outcome: answer === '42' ? 'pass' : 'fail', ms: 1 };
    appendFileSync(process.env.GATED_RESULTS, JSON.stringify(line) + '\n');
  }
}
EOF
done

w .gate.d/lib.ts <<EOF
// lib.ts — what the scripts share; not numbered, so the gate does not load it as a script
export const ARCH = '$arch' as const;
EOF
w .gate.d/01-hosts.ts <<EOF
// 01-hosts.ts — one host: this machine (no ssh), two cores, its scratch space under root
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  g.host({ name: 'here', arch: '$arch', root: '$dir-host', env: {}, cores: ['0', '1'] });
};
EOF
w .gate.d/10-suites.ts <<'EOF'
// 10-suites.ts — one suite per workspace: its runner, its items, what it must pass
import type { GateConfig, Suite } from '@go-go-golems/ctk-gate';
import { ARCH } from '#gate/lib.ts';

const suite = (ws: string): Suite => ({
  name: `test/${ws}`,
  what: `${ws}'s runner`,
  cwd: ws,
  argv: ['node', 'run.mjs'],
  list: ['node', 'run.mjs', 'list'],
  report: 'records',
  arch: [ARCH],
  jobs: 1,
  minutes: 0.05,
  timeout: 2,
  workspaces: [ws],
  expect: { k: { min: 3 } },
  tiers: ['full'],
});

export default (g: GateConfig) => {
  g.suite(suite('a'));
  g.suite(suite('b'));
};
EOF
w .gate.d/90-events.ts <<'EOF'
// 90-events.ts — test: what the change reaches; pr: everything, required where the change reaches it
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  const base = { sentBy: 'an agent', tier: null, mayTakeEverything: true, campaigns: 'none', timing: false, preemptible: false } as const;
  g.event('test', { ...base, runs: 'what the change reaches', take: [{ suites: ['test/*'], when: 'reached', strength: 'required', why: 'reached' }] });
  g.event('pr', {
    ...base,
    sentBy: 'the coordinator',
    runs: 'everything',
    take: [
      { suites: ['*'], when: 'reached', strength: 'required', why: 'reached' },
      { suites: ['*'], when: 'rest', strength: 'recommended', why: 'the rest' },
    ],
  });
};
EOF

# node_modules as npm leaves it for two linked workspaces (no third-party packages)
mkdir -p "$dir/node_modules"
ln -s ../a "$dir/node_modules/a"
ln -s ../b "$dir/node_modules/b"
cp "$dir/package-lock.json" "$dir/node_modules/.package-lock.json"

# the gate, copied in (where the gate lives is the repository's business)
mkdir -p "$dir/vendor/gate"
for e in "$gate"/*; do
  case "$(basename "$e")" in node_modules | out | test) ;; *) cp -r "$e" "$dir/vendor/gate/" ;; esac
done

git -C "$dir" init -q -b main
git -C "$dir" add -A
git -C "$dir" -c user.name=toy -c user.email=toy@example.invalid commit -q -m toy
git -C "$dir" checkout -q -b work
echo "$dir: the toy repository, on branch work"

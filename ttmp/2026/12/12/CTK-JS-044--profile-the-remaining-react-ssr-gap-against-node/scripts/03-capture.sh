#!/usr/bin/env bash
# From repository root: batch bash .../03-capture.sh ../../trace-repl-wt/js-028
set -euo pipefail
s=$(realpath "$(dirname "$0")")
w=$s/work
bash "$s/01-input.sh"
export TMPDIR=$w GOWORK=off CTK_JS_PROFILE=$w/profile.json
app=$w/app
mkdir "$app"
cp -R apps/js/{src,runtime,package.json} "$app/"
# The public capture path uses default PGO and deletes the profile directory.
# Change only the selection and the retention of evidence in this private copy.
python3 - "$app/src" <<'PY'
from pathlib import Path
import sys
def edit(name, changes):
    file = Path(sys.argv[1])/name
    src = file.read_text()
    for before, after in changes:
        assert src.count(before) == 1, before
        src = src.replace(before, after)
    file.write_text(src)
edit('stages.ts', [('const p = compileWhole(module, {', """const p = compileWhole(module, {
      ssrExperiments: ['iteration', 'dispatch', 'output', 'scan', 'strings'],""")])
edit('native-costs.ts', [
    ('realpathSync, rmSync', 'realpathSync, writeFileSync'),
    ('return { calls: groups,', """writeFileSync(join(dir, 'names.json'), JSON.stringify(p.names));
    writeFileSync(join(dir, 'sites.json'), JSON.stringify([...groups.values()].flat()));
    writeFileSync(join(dir, 'selection.json'), JSON.stringify(p.ssrSelections));
    return { calls: groups,"""),
    ('rmSync(dir, { recursive: true, force: true });', "writeFileSync(join(tmpdir(), 'cost-dir'), dir);")])
PY
cd "$1"
go run ./cmd/trace-repl capture "$w/react-ssr200.js" --domain ctk --variant c --ctk-js "$app" \
  --ctk-node "$s/02-stage-node.sh" --ctk-native-costs -o "$w/capture"
d=$(cat "$w/cost-dir")
objcopy -O binary --only-section=.text "$d/program.so" "$w/local.text"
sha256sum "$w/local.text" "$d/program.so"
cat "$d/selection.json"
echo

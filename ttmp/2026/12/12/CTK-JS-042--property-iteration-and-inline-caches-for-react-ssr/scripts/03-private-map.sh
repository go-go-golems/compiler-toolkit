#!/bin/bash
# From the worktree root, batch bash .../03-private-map.sh
# Research only. The shared working tree compiler remains untouched.
set -eu
s=$(realpath "$(dirname "$0")")
p=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts/pinned)
w=$s/work/private
mkdir -p "$w/copy"
cp -R apps/js/{package.json,src,runtime} "$w/copy/"
python3 - "$w/copy" <<'PY'
from pathlib import Path
import sys
root=Path(sys.argv[1])
def edit(path, find, replacement):
    f=root/path
    text=f.read_text()
    assert text.count(find)==1
    f.write_text(text.replace(find, replacement))
# Use the existing interned builtin, a private dictionary map, and the normal epoch.
anchor = "  image.name('FunctionPrototypeHasInstanceFunction'"
edit('src/builtins.ts', anchor, """  const ownCheck = fn('ObjectPrototypeHasOwnProperty', 1, 'hasOwnProperty');
  const ownMap = image.map('JSFunction', image.object('FunctionPrototype'),
    MAP_BITS.callable | MAP_BITS.dictionary | MAP_BITS.extensible | MAP_BITS.prototypeMap);
  image.setMap(ownCheck, image.name('OwnCheckMap', ownMap));
"""+anchor)
edit('src/rtq/externs.ts', "['RuntimeState', 'ObjectPrototype'", "['OwnCheckMap', 'RuntimeState', 'ObjectPrototype'")
edit('runtime/ics.rtq', 'macro PrototypeEpoch(): Smi', 'extern macro OwnCheckMap(): Map;\nmacro PrototypeEpoch(): Smi')
edit('runtime/ics.rtq', '      if (MapIsDictionary(map)) {\n        // its own dictionary', """      if (map == OwnCheckMap() && DictionaryFind(o.properties, key) < 0) {
        holder = map.prototype;
      } else if (MapIsDictionary(map)) {
        // its own dictionary""")
PY
sed -e 's|@go-go-golems/ctk-js|./copy/src/index.ts|' -e 's|\.\./.*/apps/js/src/|./copy/src/|' "$s/01-loads.ts" > "$w/loads.ts"
export TMPDIR=$w CTK_THIRD_PARTY=$p CTK_JS_NODE=/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node
node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 "$w/loads.ts" "$p" > "$w/loads.json"
cp "$w/loads.json" "$s/../sources/private-map.json"

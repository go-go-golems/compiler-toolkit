#!/bin/bash
# Keep the original eight parses. Exercise the same methods on a second
# receiver shape after the checksum, in the same V8 capture.
set -eu
s=$(realpath "$(dirname "$0")")
w=$s/pinned
sed '$d' "$w/acorn-parse8.js" >"$w/acorn-parse-probe.js"
cat >>"$w/acorn-parse-probe.js" <<'JS'
  var changed = new acorn.Parser({ ecmaVersion: 2022, sourceType: "script" }, INPUT);
  changed.extra = true;
  changed.parse();
})();
JS
exec bash "$s/05-join.sh" acorn-parse-probe "$1" acorn-parse "$2"

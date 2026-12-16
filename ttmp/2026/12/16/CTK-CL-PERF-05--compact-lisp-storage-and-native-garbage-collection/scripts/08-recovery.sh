#!/usr/bin/env bash
# At the repository root. Regenerate the CL-018 drivers with just the heap class changed.
set -euo pipefail
dir=$(dirname "$0")
ticket=$(dirname "$dir")
driver="$dir/08-scanner"
mkdir "$driver"
cleanup() {
  npm run -s gate -- unlink 56-heap-recovery.local.ts 92-faults.local.ts
  rm -f -- "$driver/92-session.mjs" "$driver/92-recovery.mjs" "$driver/94-native.mjs"
  rmdir "$driver"
}
trap cleanup EXIT
python3 - "$driver" <<'PY'
import sys
from pathlib import Path
driver = Path(sys.argv[1])
prefix = '../../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/'
original = driver/prefix
for name in ('92-session.mjs','92-recovery.mjs','94-native.mjs'):
    text = (original/name).read_text()
    if name == '92-session.mjs':
        for before,after in [
            ('{ Heap, World, Session', "{ NativeHeap as Heap } from '@go-go-golems/ctk-common-lisp/node-heap';\nimport { World, Session"),
            ('./90-observe.mjs',prefix+'90-observe.mjs'),
            ('new URL(file,', "new URL('"+prefix+"'+file,"),
        ]:
            assert text.count(before)==1
            text = text.replace(before,after)
    (driver/name).write_text(text)
PY
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/92-faults.ts "$ticket/gate/56-heap-recovery.ts"
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --no-supersede \
  --suites cl/fault-recovery,cl/fault-native,cl/heap-recovery,cl/heap-interruption

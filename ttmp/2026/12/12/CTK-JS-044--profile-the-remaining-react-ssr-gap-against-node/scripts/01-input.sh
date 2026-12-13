#!/usr/bin/env bash
# Fresh reconstruction if r4774's files are gone. Run through batch from the repository root.
set -euo pipefail
s=$(realpath "$(dirname "$0")")
w=$s/work
mkdir -p "$w"
if ! test -f "$w/profile.json" || ! test -f "$w/react-ssr200.js"; then
  # esbuild embeds relative paths. Match uu's four parent directories from the work/js directory.
  export CTK_THIRD_PARTY=$w/_third_party TMPDIR=$w
  out=$w/timing/build/work
  mkdir -p "$out/js"
  node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 --input-type=module - "$out" "$w" <<'JS'
import { copyFileSync, writeFileSync } from 'node:fs';
import { jsSize, jsWorkload, profileFile, trainJs, trainSize } from './tools/bench-js/js.ts';
import { programSource } from './tools/bench-js/programs.ts';
const [out, w] = process.argv.slice(2), name = 'react-ssr', cfg = jsWorkload(name), training = trainSize(cfg);
writeFileSync(w + '/react-ssr200.js', programSource(name, jsSize(cfg,'node',false).consts, out + '/js'));
trainJs(out, name, training, console.log);
copyFileSync(profileFile(out, name, training), w + '/profile.json');
JS
fi
cd "$w"
sha256sum -c <<'HASH'
817d8a8a1d82d2a1f7ba88669b5ae41f3419709f04512c5b3b5d67cf1a8083f0  react-ssr200.js
ba198dd43ecd7e0033401c99d674604c9ea2a81cabd337c866f38826221acb13  profile.json
HASH

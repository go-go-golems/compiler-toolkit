#!/bin/sh
set -eu
cd os/pulse && node --input-type=module <<'JS'
import { build } from 'esbuild';
const js = await build({entryPoints:['workstation/check.ts'],bundle:true,platform:'browser',format:'cjs',conditions:['ctk-source'],write:false});
const m={exports:{}};new Function('module','exports',js.outputFiles[0].text)(m,m.exports);await m.exports.checkReview(); console.log('review checks passed')
JS

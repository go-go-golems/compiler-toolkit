// measure/build.mjs: how long the build phase of the fused kernel takes, first time and warmed up → data/build.json
import { writeFileSync } from 'node:fs';
import { fusedMlp } from '@go-go-golems/ctk-infer/probes';
const t = []; for (let i = 0; i < 60; i++) { const s = performance.now(); fusedMlp(64, 32, 12); t.push(performance.now() - s); }
const out = { firstMs: t[0], medianMs: [...t.slice(20)].sort((a, b) => a - b)[20], node: process.version };
writeFileSync(new URL('../data/build.json', import.meta.url), JSON.stringify(out)); console.log(out);

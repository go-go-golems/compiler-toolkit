// 07-node-sizing.ts — CTK-JS-016 design: how long each candidate runs on node 22.23.5 at a few sizes, to choose the
// timed and training sizes (laptop numbers, for sizing only: never a result).
//
//   node --conditions=ctk-source 07-node-sizing.ts OCTANE_DIR WORK [program…]
//
// The programs are made as 05-feasibility.ts makes them, with the sizes below; each runs once per size under node
// 22.23.5 (all tiers) and once under --max-opt=1 (Sparkplug), and its wall time is printed with its first output line.

import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { captureNode } from '@go-go-golems/ctk-js';
import { fetchLadder } from '../../../../../../apps/js/ladder/fetch.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROGRAMS = join(HERE, 'programs');
const [octane, work, ...named] = process.argv.slice(2);
mkdirSync(work, { recursive: true });
const modules = fetchLadder({ offline: false });
const node = captureNode()!;
const acornText = readFileSync(join(modules, 'acorn/dist/acorn.js'), 'utf8');

const SIZES: Record<string, { kind: 'octane' | 'bundle'; sizes: Record<string, number | string>[] }> = {
  richards: { kind: 'octane', sizes: [{ N: 10 }, { N: 100 }, { N: 1000 }] },
  deltablue: { kind: 'octane', sizes: [{ N: 10 }, { N: 100 }, { N: 1000 }] },
  'navier-stokes': { kind: 'octane', sizes: [{ N: 10 }, { N: 100 }] },
  splay: { kind: 'octane', sizes: [{ N: 10 }, { N: 100 }] },
  crypto: { kind: 'octane', sizes: [{ N: 10 }, { N: 100 }] },
  'acorn-parse': { kind: 'bundle', sizes: [{ N: 10, INPUT: acornText }, { N: 100, INPUT: acornText }] },
  'react-ssr': { kind: 'bundle', sizes: [{ N: 10, R: 200 }, { N: 100, R: 200 }] },
  'semver-many': { kind: 'bundle', sizes: [{ N: 10, K: 1000 }, { N: 100, K: 1000 }] },
  'picomatch-many': { kind: 'bundle', sizes: [{ N: 10, K: 2000 }, { N: 100, K: 2000 }] },
  'cookie-many': { kind: 'bundle', sizes: [{ N: 10, K: 2000 }, { N: 100, K: 2000 }] },
};

const prelude = (c: Record<string, number | string>) => Object.entries(c).map(([k, v]) => `const ${k} = ${JSON.stringify(v)};`).join('\n') + '\n';
for (const [name, spec] of Object.entries(SIZES)) {
  if (named.length && !named.includes(name)) continue;
  for (const consts of spec.sizes) {
    const tag = Object.entries(consts).filter(([k]) => k !== 'INPUT').map(([k, v]) => `${k}${v}`).join('-');
    const file = join(work, `${name}-${tag}.js`);
    if (spec.kind === 'octane')
      writeFileSync(file, [prelude(consts), ...['octane-shim.js'].map(f => readFileSync(join(PROGRAMS, f), 'utf8')), readFileSync(join(octane, `${name}.js`), 'utf8'), readFileSync(join(PROGRAMS, `${name}.check.js`), 'utf8'), readFileSync(join(PROGRAMS, 'octane-run.js'), 'utf8')].join('\n'));
    else {
      // out of the repository first, as the ladder does (05-feasibility.ts says why)
      const entry = join(work, `${name}.driver.js`);
      copyFileSync(join(PROGRAMS, `${name}.driver.js`), entry);
      buildSync({ entryPoints: [entry], absWorkingDir: work, bundle: true, platform: 'node', format: 'iife', nodePaths: [modules], outfile: file, logLevel: 'silent', define: { 'process.env.NODE_ENV': '"production"' }, alias: { 'react-dom-server-legacy': join(modules, 'react-dom/cjs/react-dom-server-legacy.node.production.js') }, banner: { js: prelude(consts) } });
    }
    for (const flags of [[], ['--max-opt=1']]) {
      const t0 = performance.now();
      const r = spawnSync(node, [...flags, file], { encoding: 'utf8', maxBuffer: 1 << 26 });
      const ms = Math.round(performance.now() - t0);
      console.log(`${name}\t${tag}\t${flags.join(' ') || 'all tiers'}\t${ms} ms\t${r.status}\t${(r.stdout.split('\n')[0] || r.stderr.split('\n')[0]).slice(0, 80)}`);
    }
  }
}

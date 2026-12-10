// programs.ts — the real programs of tools/bench-js (CTK-JS-016 design-doc/01 §2): how each is made into one
// JavaScript file. Nothing third-party is in the repository: the Octane files are downloaded (programs/octane.ts), the
// packages are apps/js's ladder's (pinned npm tarballs, apps/js/ladder/fetch.ts); the shim, the checks and the drivers
// in programs/ are ours.
//
// - An Octane program is its constants (`const N = …; const SEED = …;`), programs/octane-shim.js (the benchmark
//   registry, a deterministic Math.random from SEED, an alert that throws), the downloaded benchmark file unchanged,
//   programs/<name>.check.js (what the checksum reads) and programs/octane-run.js (set up, run N times, print the
//   benchmark's name, N and the checksum, tear down).
// - A package program is programs/<name>.driver.js bundled with the ladder's packages by esbuild, as the ladder bundles
//   its rungs (iife, NODE_ENV production), with its constants before the bundle. A compiled program reads no files and
//   no arguments: `INPUT` names a file under the ladder's node_modules, and the constant is that file's text. The
//   driver is copied out of the repository first, as the ladder's bundle does: from its own directory esbuild would
//   resolve a package in the repository's node_modules (acorn 8.19.0, not the ladder's 8.17.0) or a home directory's.

import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { fetchLadder } from '../../apps/js/ladder/fetch.ts';
import { fetchOctane } from './programs/octane.ts';

export const PROGRAMS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'programs');

/** the constants as the lines put before a program */
const prelude = (consts: Record<string, number | string>, modules: () => string): string =>
  Object.entries(consts)
    .map(([k, v]) => `const ${k} = ${JSON.stringify(k === 'INPUT' ? readFileSync(join(modules(), String(v)), 'utf8') : v)};`)
    .join('\n') + '\n';

/** the program's text at these constants; `work` is where a driver is copied and bundled */
export function programSource(name: string, consts: Record<string, number | string>, work: string): string {
  let modules: string | null = null;
  const ladder = () => (modules ??= fetchLadder({ offline: false }));
  if (existsSync(join(PROGRAMS_DIR, `${name}.check.js`))) {
    const octane = fetchOctane();
    const piece = (f: string) => readFileSync(f, 'utf8');
    return [prelude(consts, ladder), piece(join(PROGRAMS_DIR, 'octane-shim.js')), piece(join(octane, `${name}.js`)), piece(join(PROGRAMS_DIR, `${name}.check.js`)), piece(join(PROGRAMS_DIR, 'octane-run.js'))].join('\n');
  }
  const driver = join(PROGRAMS_DIR, `${name}.driver.js`);
  if (!existsSync(driver)) throw new Error(`no program ${name} in ${PROGRAMS_DIR}`);
  const entry = join(work, `${name}.driver.js`);
  copyFileSync(driver, entry);
  const r = buildSync({
    entryPoints: [entry],
    absWorkingDir: work,
    bundle: true,
    platform: 'node',
    format: 'iife',
    nodePaths: [ladder()],
    write: false,
    logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
    alias: { 'react-dom-server-legacy': join(ladder(), 'react-dom/cjs/react-dom-server-legacy.node.production.js') },
    banner: { js: prelude(consts, ladder) },
  });
  return r.outputFiles[0]!.text;
}

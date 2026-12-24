// Bundle for a page. dist/circuit.cjs is the whole compiler, as a
// CommonJS module and as the global CircuitCompiler;
// dist/engine.cjs only runs kernels that are already compiled.
// Readable unless --minify is given.
import { build } from 'esbuild';

import {
  writeFileSync, mkdirSync, readFileSync, existsSync,
} from 'node:fs';

const here = (p) => new URL(p, import.meta.url);

const notice = (name, files) => {
  const f = files.map(here).find((p) => existsSync(p));
  return f
    ? `${name}\n${readFileSync(f, 'utf8').trim()}`
    : `${name}: MIT license`;
};

// both parts are under the MIT license, which asks that its text
// travels with the code
const toolkit = notice(
  'go-go-golems/compiler-toolkit, with apps/circuit',
  ['../../LICENSE', '../../packages/toolkit/LICENSE']
);

const acorn = notice('acorn, the JavaScript parser', [
  '../../node_modules/acorn/LICENSE',
]);

const LICENSES = `/*\n${toolkit}\n\n${acorn}\n*/\n`;

const out = await build({
  entryPoints: ['src/index.ts'], bundle: true, format: 'iife',
  globalName: 'CircuitCompiler', platform: 'browser',
  target: 'es2022', conditions: ['ctk-source'],
  minify: process.argv.includes('--minify'),
  write: false, legalComments: 'none', logLevel: 'warning',
  metafile: true,
});

const js =
  '// The circuit compiler, bundled from apps/circuit of '
  + 'go-go-golems/compiler-toolkit (MIT). Generated: do not edit.\n'
  + `${LICENSES}${out.outputFiles[0].text}\n`
  + "if (typeof module === 'object') module.exports = "
  + 'CircuitCompiler;\n';

mkdirSync('dist', { recursive: true });

const small = await build({
  entryPoints: ['src/engine.ts'], bundle: true, format: 'cjs',
  platform: 'browser', target: 'es2022', conditions: ['ctk-source'],
  write: false, legalComments: 'none', logLevel: 'warning',
});

writeFileSync(
  'dist/engine.cjs',
  '// Runs compiled kernels. Bundled from apps/circuit of '
    + 'go-go-golems/compiler-toolkit (MIT). Generated: do not '
    + 'edit.\n'
    + `${small.outputFiles[0].text}`
);

writeFileSync('dist/circuit.cjs', js);
const by = {};

for (const [f, o] of Object.entries(
  Object.values(out.metafile.outputs)[0].inputs
)) {
  const k = f
    .replace(/^(\.\.\/)+/, '')
    .split('/')
    .slice(0, 2)
    .join('/');
  by[k] = (by[k] || 0) + o.bytesInOutput;
}

console.log(
  `dist/circuit.cjs ${(js.length / 1024).toFixed(0)} KB`,
  Object.entries(by)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([k, v]) => `${k} ${(v / 1024).toFixed(0)}`)
    .join(', ')
);

// check.mjs — `npm run check`, the quick check the gate runs on a workspace a change reaches (the other apps type-check
// there): this app is JavaScript, so it loads every module of compiler/ against the toolkit (an import the toolkit no
// longer exports fails here), and syntax-checks the scripts in tools/ and tests/, which run when called.
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.m?js$/.test(f) ? [p] : [];
  });

// gen-interp.js is a script (it writes runtime/gen/interp_ops.inc): parsed, not loaded
const isScript = (f) => f.endsWith('gen-interp.js');
const modules = files(join(app, 'compiler')).filter((f) => !isScript(f));
for (const f of modules) await import(pathToFileURL(f).href);
const scripts = [...files(join(app, 'compiler')).filter(isScript), ...files(join(app, 'tools')), ...files(join(app, 'tests'))];
for (const f of scripts) execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' });
console.log(`check: ${modules.length} compiler modules loaded, ${scripts.length} scripts parsed (${relative(process.cwd(), app) || '.'})`);

// 02-page.ts — builds the page "SQL that can wait" from the sources of apps/ask:
//
//   cd apps/ask && node --conditions=ctk-source ../../ttmp/2026/12/23/CTK-ASK-001--sql-for-functions-that-take-seconds/scripts/02-page.ts OUT
//
//   OUT/toolkit.js   the toolkit, Mid and the WebAssembly back end in one file
//   OUT/ask/*.js     apps/ask/src and the shop of its examples, without types but with their comments
//   OUT/saved.json   a query that ran in Node, at the pace of real calls, until nine answers were there
//   OUT/index.html, page.js, examples.js   from sources/page
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), repo = resolve(here, '../../../../../..'), app = join(repo, 'apps/ask'), out = resolve(process.argv[2]);
mkdirSync(join(out, 'ask'), { recursive: true });

// ---- the toolkit
const entry = join(app, 'entry.tmp.ts');
writeFileSync(entry, `export * from '@go-go-golems/compiler-toolkit';
export { MidControl, SsaBuilder, assignSlots, mid } from '@go-go-golems/ctk-mid';
export { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
`);
execFileSync(join(repo, 'node_modules/.bin/esbuild'), [entry, '--bundle', '--format=esm', '--conditions=ctk-source', '--platform=browser', `--outfile=${join(out, 'toolkit.js')}`, '--log-level=error',
  '--banner:js=// @go-go-golems/compiler-toolkit, ctk-mid and ctk-backend/wasm in one file, made with esbuild. https://github.com/go-go-golems/compiler-toolkit']);
rmSync(entry);

// ---- the application without its types. Stripping leaves blanks where the types were, and these are taken out.
function plain(source: string): string {
  const js = stripTypeScriptTypes(source, { mode: 'strip' });
  let text = '';
  for (let i = 0; i < js.length; ) {
    if (js[i] === source[i]) { text += js[i++]; continue; }
    let end = i;
    for (let k = i; k < js.length && (js[k] === ' ' || js[k] === '\n' || js[k] !== source[k]); k++) if (js[k] !== source[k]) end = k + 1;
    const lineStart = text.lastIndexOf('\n') + 1, alone = text.slice(lineStart).trim() === '' && /^[ \t]*\n/.test(js.slice(end));
    if (alone) { // a declaration of types alone: with its comment
      text = text.slice(0, lineStart).replace(/(^|\n)[ \t]*\/\*\*(?:(?!\*\/)[^])*\*\/[ \t]*\n$/, '$1');
      end = js.indexOf('\n', end) + 1;
    } else if (/^[ \t]*[,;)\]}]/.test(js.slice(end))) { text = text.trimEnd(); while (js[end] === ' ') end++; }
    i = end;
  }
  return text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')
    .replace(/from '\.\.\/src\//g, `from './`).replace(/from '\.\/([\w-]+)\.ts'/g, `from './$1.js'`)
    .replace(/from '@go-go-golems\/(compiler-toolkit|ctk-mid|ctk-backend\/wasm)'/g, `from '../toolkit.js'`);
}
const files = [...readdirSync(join(app, 'src')).map(f => join(app, 'src', f)), join(app, 'examples/shop.ts')];
for (const f of files) writeFileSync(join(out, 'ask', f.split('/').pop()!.replace(/\.ts$/, '.js')), plain(readFileSync(f, 'utf8')));
for (const f of ['index.html', 'page.js', 'examples.js']) copyFileSync(join(here, '../sources/page', f), join(out, f));

// ---- a query that has come halfway, made with the very files the page uses
const { shop } = await import(pathToFileURL(join(out, 'ask/shop.js')).href);
const { EXAMPLES: [{ sql }] } = await import(pathToFileURL(join(out, 'examples.js')).href);
const events: { kind: string; at: number }[] = [], query = shop().query(sql), start = performance.now();
const run = query.start({ observe: (e: { kind: string; at: number }) => events.push({ ...e, at: Math.round((e.at - start) * 100) / 100 }) });
while (run.counts.answers < 9) await new Promise(r => setTimeout(r, 1));
run.pause({ now: true });
const saved = run.save();
writeFileSync(join(out, 'saved.json'), JSON.stringify({ sql, stamp: saved.stamp, memory: Buffer.from(saved.memory).toString('base64'), events, length: Math.round(performance.now() - start) }));
console.log(`${files.length} files, saved after ${run.counts.answers} answers: ${saved.memory.length} bytes, ${run.rows().length} rows are certain`);
process.exit(0);

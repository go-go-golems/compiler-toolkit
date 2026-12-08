// 01-port-frontend.mjs — one-time generator: the ds-js-os Typed front end (the workbench's vendored typed-wasm.js,
// its frontend/ sections only) as a TypeScript module for apps/typed. Mechanical steps only: the IIFE, the lexical
// index (the P4's C scanner) and the Wasm backend are dropped, the tape constants are imported, classes get an index
// signature, and declared parameters get `any`. The result is then edited by hand (see the diary).
//
//   node 01-port-frontend.mjs <workbench>/vendor/ds-js-os/compiler/typed/typed-wasm.js <out.ts>
import { readFileSync, writeFileSync } from 'node:fs';

const [src, out] = process.argv.slice(2);
const lines = readFileSync(src, 'utf8').split('\n');
const at = (marker) => {
  const k = lines.findIndex((l) => l.startsWith(marker));
  if (k < 0) throw new Error('no line ' + marker);
  return k;
};
// declarations.js through inspect.js (the Lexer is written by hand in the header)
const body = lines.slice(at('// ---- frontend/declarations.js'), at('// ---- frontend/compile.js'));

const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return']);
const typeParams = (params) =>
  params
    .split(/,(?![^{]*})/)
    .map((p) => {
      const t = p.trim();
      if (!t) return p;
      if (t.startsWith('...')) return p.replace(t, `${t}: any[]`);
      const eq = t.indexOf('=');
      if (t.startsWith('{')) return p.replace(t, `${t}: any`);
      if (eq > 0) return p.replace(t, `${t.slice(0, eq).trim()}: any = ${t.slice(eq + 1).trim()}`);
      return p.replace(t, `${t}: any`);
    })
    .join(',');

const res = [];
for (let line of body) {
  if (/^const \{UNREACHABLE,/.test(line) || /^    I32_|^    F32|^    I32_LT_U/.test(line)) continue; // tape import
  let m;
  if ((m = /^(\s*)class (\w+)( extends \w+)? \{$/.exec(line))) {
    res.push(line, `${m[1]}    [key: string]: any;`);
    continue;
  }
  if ((m = /^(\s*)(?:async )?function (\w+)\((.*)\) \{$/.exec(line))) line = `${m[1]}function ${m[2]}(${typeParams(m[3])}) {`;
  else if ((m = /^(    )(\w+)\((.*)\) \{(.*)$/.exec(line)) && !KEYWORDS.has(m[2]))
    line = `${m[1]}${m[2]}(${typeParams(m[3])}) {${m[4]}`;
  res.push(line);
}
writeFileSync(out, res.join('\n') + '\n');
console.log(`${res.length} lines -> ${out}`);

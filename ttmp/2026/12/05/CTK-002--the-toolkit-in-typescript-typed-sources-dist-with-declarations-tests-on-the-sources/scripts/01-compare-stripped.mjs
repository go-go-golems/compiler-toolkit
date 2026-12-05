// 01-compare-stripped.mjs — does a .ts source run the same code as the .js it replaced? Strips the types from each
// packages/toolkit/src/**/*.ts (node:module stripTypeScriptTypes), takes the .js from a git revision (default HEAD),
// tokenizes both (identifiers, numbers, strings, punctuation; comments and whitespace dropped; a comma before a closing
// bracket dropped, as formatters add or remove those) and prints the token differences with some context. An import
// path that changed only from .js to .ts is not a difference.
//
// usage: node 01-compare-stripped.mjs [repo-root] [rev]
import { stripTypeScriptTypes } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.argv[2] ?? process.cwd();
const rev = process.argv[3] ?? 'HEAD';
const src = join(root, 'packages/toolkit/src');

function tokens(code) {
  const out = [];
  const re =
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|`(?:\\[\s\S]|[^`\\])*`|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\n[])+\/[gimsuy]*|0x[0-9a-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:e-?\d+)?|[A-Za-z_$][\w$]*|=>|\.\.\.|\?\?=?|\?\.|[=!]==?|[<>]=?|&&|\|\||\*\*|[-+*/%&|^]=?|\+\+|--|[{}()[\];,.:?~!@#=]|\s+/gy;
  let m;
  let end = 0;
  while ((m = re.exec(code))) {
    const t = m[0];
    end = re.lastIndex;
    if (/^\s/.test(t) || t.startsWith('//') || t.startsWith('/*')) continue;
    out.push(t);
  }
  if (end < code.length) out.push(`<<untokenized: ${JSON.stringify(code.slice(end, end + 40))}>>`);
  // a trailing comma before a closing bracket is formatting
  return out.filter((t, i) => !(t === ',' && [')', ']', '}'].includes(out[i + 1])));
}

const files = [];
const walk = d => {
  for (const e of readdirSync(d, { withFileTypes: true }))
    if (e.isDirectory()) walk(join(d, e.name));
    else if (e.name.endsWith('.ts')) files.push(join(d, e.name));
};
walk(src);

let total = 0;
for (const f of files.sort()) {
  const rel = relative(root, f);
  const jsRel = rel.replace(/\.ts$/, '.js');
  let old;
  try {
    old = execFileSync('git', ['-C', root, 'show', `${rev}:${jsRel}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    console.log(`${rel}: new (no ${jsRel} at ${rev})`);
    continue;
  }
  const a = tokens(old);
  const b = tokens(stripTypeScriptTypes(readFileSync(f, 'utf8')));
  // longest common subsequence on tokens, then print the differing runs
  const n = a.length, m = b.length;
  const w = m + 1;
  const L = new Uint32Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      L[i * w + j] = a[i] === b[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
  const diffs = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { i++; j++; continue; }
    const s = { i, j, del: [], add: [] };
    while ((i < n || j < m) && !(i < n && j < m && a[i] === b[j])) {
      if (j < m && (i >= n || L[i * w + j + 1] >= L[(i + 1) * w + j])) s.add.push(b[j++]);
      else s.del.push(a[i++]);
    }
    // an import path that changed only its extension is the conversion itself
    const ext = x => x.replace(/\.ts'$/, ".js'");
    if (!(s.del.length === 1 && s.add.length === 1 && ext(s.add[0]) === s.del[0])) diffs.push(s);
  }
  console.log(`${rel}: ${a.length} tokens before, ${b.length} after, ${diffs.length} difference${diffs.length === 1 ? '' : 's'}`);
  for (const d of diffs) {
    const ctx = a.slice(Math.max(0, d.i - 6), d.i).join(' ');
    console.log(`  … ${ctx}\n    - ${d.del.join(' ')}\n    + ${d.add.join(' ')}`);
  }
  total += diffs.length;
}
console.log(`total: ${total} difference${total === 1 ? '' : 's'}`);

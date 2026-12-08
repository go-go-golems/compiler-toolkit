// 06-rename-mentions.mjs — in the comments of compiler/, tests/ and tools/, the mentions of this repository's own files
// by their old .js/.mjs names become .ts, where that is certain:
//   - a file's first line naming the file itself (`// select.js — …`);
//   - a mention with a directory part (`frontend/records.js`, `../sm83/spec.js`, `compiler/image.js`) that resolves,
//     relative to the file, to compiler/ or to the repository root, to a .ts file that exists here.
// Mentions of the lab's and the book's files (`lib/hir/passes.js`, `hir/tk/select.js`, `recomp/emit.js`) resolve to
// nothing here and stay. Bare names (`select.js`, without a directory) stay: many name the lab's or the book's file.
//
//   node 06-rename-mentions.mjs REPO [--write]        prints each change; --write applies them
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const [repo, flag] = process.argv.slice(2);
const files = execFileSync('git', ['-C', repo, 'ls-files', 'compiler', 'tests', 'tools'], { encoding: 'utf8' })
  .split('\n')
  .filter((f) => f.endsWith('.ts'));
let n = 0;
for (const f of files) {
  const path = join(repo, f);
  const lines = readFileSync(path, 'utf8').split('\n');
  let changed = false;
  lines.forEach((line, i) => {
    // the comment part of the line: from `//`, or all of a line inside a /** */ block
    const c = /^\s*(\*|\/\*\*)/.test(line) ? 0 : line.indexOf('//');
    if (c < 0) return;
    const self = basename(f, '.ts');
    let out = line.slice(c);
    if (i === 0) out = out.replace(new RegExp(`^// ${self.replace(/[.]/g, '\\.')}\\.m?js — `), `// ${self}.ts — `);
    out = out.replace(/(?<![\w./-])((?:\.\.?\/|[\w-]+\/)[\w./{},-]*?)([\w-]+)\.m?js\b/g, (m, dir, name) => {
      if (dir.includes('{')) return m;
      for (const base of [dirname(path), join(repo, 'compiler'), repo]) {
        const t = resolve(base, dir, `${name}.ts`);
        if (t.startsWith(resolve(repo) + '/') && existsSync(t)) return `${dir}${name}.ts`;
      }
      return m;
    });
    out = line.slice(0, c) + out;
    if (out !== line) {
      console.log(`${f}:${i + 1}\n  - ${line.trim()}\n  + ${out.trim()}`);
      lines[i] = out;
      changed = true;
      n++;
    }
  });
  if (changed && flag === '--write') writeFileSync(path, lines.join('\n'));
}
console.log(`${n} lines${flag === '--write' ? ' changed' : ' would change'}`);

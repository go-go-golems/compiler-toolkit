// refs.ts — the rule that makes ticket folders inert (README.md, "How a run works"): no workspace's code names a path
// under ttmp/. Ticket folders hold history (designs, diaries, one-off scripts); a workspace that needs one of their
// scripts moves it into the workspace. Because the rule is checked (this file, as the suite check/ticket-references,
// and in the gate's tests), a change under ttmp/ selects nothing.
//
// Code is every source file of a workspace (TypeScript and JavaScript, C, shell, Python), its comments aside: a comment
// may cite a ticket's document, and Markdown and data files may too (provenance), since none of them makes a read
// (CTK-007's folder is named so: bench results' and a fixture's provenance fields, comments in packages/rv32 and
// packages/backend). A line of code that names ttmp/ without reading it is declared in NAMES, with why; an entry that
// no longer matches a line is stale, and fails the check too.
//
//   node tools/gate/refs.ts [REPO]     prints each reference as file:line, exits 1 if there is any

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readWorkspaces } from './select.ts';

/** the workspaces exempt: the gate and gated, whose selection rules and tests handle ttmp/ paths as data (they read
 * none) */
export const EXEMPT = ['tools/gate', 'tools/gated'];

/** lines of code that name ttmp/ without reading it: the file, the text the line contains, and why */
export const NAMES: { file: string; text: string; why: string }[] = [
  { file: 'tools/bench/uu.sh', text: "--exclude 'ttmp/**/sources'", why: "an rsync exclude: uu's copy leaves the tickets' imported sources out" },
];

const C_LIKE = /\.(m|c)?(t|j)s$|\.(c|h)$/;
const HASH = /\.(sh|py)$/;

/** the text of a C-like source file with its comments blanked (strings, template literals and newlines kept) */
export function withoutComments(src: string, hash = false): string {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    const n = src[i + 1];
    if (hash && c === '#' && (i === 0 || /\s/.test(src[i - 1]!))) {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (!hash && c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (!hash && c === '/' && n === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? src.length : end + 2;
      out += src.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < src.length && src[j] !== c && !(c !== '`' && src[j] === '\n')) j += src[j] === '\\' ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** the files of `dir` under `repo`: git's list in a checkout (tracked and untracked, not ignored), else a walk */
function filesOf(repo: string, dir: string): string[] {
  if (existsSync(join(repo, '.git')))
    return execFileSync('git', ['-C', repo, 'ls-files', '-z', '-c', '-o', '--exclude-standard', '--', dir], { encoding: 'utf8', maxBuffer: 1 << 26 })
      .split('\0')
      .filter(Boolean);
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(join(repo, d))) {
      if (e === 'node_modules') continue;
      const p = `${d}/${e}`;
      if (statSync(join(repo, p)).isDirectory()) walk(p);
      else out.push(p);
    }
  };
  if (existsSync(join(repo, dir))) walk(dir);
  return out;
}

/** every place a workspace's code names a path under ttmp/ (`file:line: text`), and every entry of `names` that matched
 * none (`stale: …`) */
export function ticketReferences(repo: string, dirs: string[] = readWorkspaces(repo).map(w => w.dir), names = NAMES): string[] {
  const out: string[] = [];
  const used = new Set<(typeof names)[number]>();
  for (const dir of dirs.filter(d => !EXEMPT.includes(d)))
    for (const f of filesOf(repo, dir)) {
      if (!C_LIKE.test(f) && !HASH.test(f)) continue;
      let text: string;
      try {
        text = readFileSync(join(repo, f), 'utf8');
      } catch {
        continue; // deleted
      }
      if (!text.includes('ttmp/')) continue;
      const code = withoutComments(text, HASH.test(f)).split('\n');
      code.forEach((l, i) => {
        if (!/(^|[^\w-])ttmp\//.test(l)) return;
        const declared = names.find(n => n.file === f && l.includes(n.text));
        if (declared) used.add(declared);
        else out.push(`${f}:${i + 1}: ${text.split('\n')[i]!.trim().slice(0, 160)}`);
      });
    }
  for (const n of names) if (!used.has(n) && dirs.some(d => n.file.startsWith(`${d}/`))) out.push(`stale: ${n.file} no longer has ${JSON.stringify(n.text)} (refs.ts NAMES)`);
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = resolve(process.argv[2] ?? join(fileURLToPath(new URL('.', import.meta.url)), '../..'));
  const refs = ticketReferences(repo);
  for (const r of refs) console.log(r);
  console.log(
    refs.length
      ? `${refs.length} reference(s) to ttmp/ in workspace code: move what is needed into the workspace (ticket folders select nothing)`
      : `no workspace's code names a path under ttmp/ (${relative(process.cwd(), repo) || '.'})`,
  );
  process.exitCode = refs.length ? 1 : 0;
}

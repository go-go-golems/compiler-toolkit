// enforce.ts — a job run with only its declared inputs (CTK-029 design §6.6; README.md, "Declared inputs").
//
// An enforced job (agent.ts, a plan with `enforce`) runs in a copy of the tree that holds only the files its suite
// declares (inputs.ts), its own node_modules beside them: links to the host's packages, and the workspaces' links as
// npm made them, relative, so that a workspace the suite does not declare is not there either. A read of any other file
// of the tree finds nothing there. Run under strace (failed file system calls only), the job's misses are matched
// against the whole tree's files: each miss that is a file or directory of the tree is a read outside its inputs, and
// fails the job by name, even when the job itself coped with the miss (an existsSync, a skipped test).
//
// What is checked is the tree. Third-party data ($CTK_THIRD_PARTY) and the toolchains are not confined: they enter the
// fingerprint by their pins and versions (inputs.ts), and missing data fails a job before it starts (agent.ts).

import { execFileSync, spawnSync } from 'node:child_process';
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, symlinkSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

/** the files of a tree: git's list in a checkout (tracked and untracked, not ignored), else every file but
 * node_modules (a gate's copy holds exactly the tree's files, cache.ts treeFiles) */
export function treeList(tree: string): string[] {
  if (existsSync(join(tree, '.git')))
    return execFileSync('git', ['-C', tree, 'ls-files', '-z', '-c', '-o', '--exclude-standard', '--deduplicate'], { encoding: 'utf8', maxBuffer: 1 << 28 })
      .split('\0')
      .filter(f => f && existsSync(join(tree, f)));
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(join(tree, d), { withFileTypes: true })) {
      if (!d && (e.name === 'node_modules' || e.name === '.git')) continue;
      const p = d ? `${d}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p);
      else out.push(p);
    }
  };
  walk('');
  return out.sort();
}

/** node_modules for a sparse tree at `dest`, from the full tree's: a link to each package by its real path, and the
 * links npm made to workspaces copied as they are (relative: they resolve inside the sparse tree, or nowhere). Returns
 * the workspace links, `node_modules/<name>` → the workspace's directory. */
function linkFarm(tree: string, dest: string): Map<string, string> {
  const src = join(tree, 'node_modules');
  const out = join(dest, 'node_modules');
  const links = new Map<string, string>();
  mkdirSync(out, { recursive: true });
  const place = (rel: string) => {
    const from = join(src, rel);
    const to = join(out, rel);
    const st = lstatSync(from);
    if (st.isSymbolicLink()) {
      const target = readlinkSync(from);
      if (!isAbsolute(target)) {
        // a workspace: node_modules/@go-go-golems/ctk-mid -> ../../packages/mid
        symlinkSync(target, to);
        links.set(`node_modules/${rel}`, relative(tree, resolve(dirname(from), target)));
        return;
      }
      symlinkSync(target, to);
    } else if (st.isFile()) copyFileSync(from, to);
    else symlinkSync(from, to);
  };
  if (!existsSync(src)) return links;
  for (const e of readdirSync(src)) {
    if (e.startsWith('@') && lstatSync(join(src, e)).isDirectory()) {
      mkdirSync(join(out, e), { recursive: true });
      for (const f of readdirSync(join(src, e))) place(`${e}/${f}`);
    } else place(e);
  }
  return links;
}

/** a sparse copy of `tree` at `dest`: the files `files` (relative), and node_modules */
export function sparseTree(tree: string, dest: string, files: string[]): Map<string, string> {
  const dirs = new Set<string>();
  for (const f of files) {
    const d = dirname(join(dest, f));
    if (!dirs.has(d)) {
      mkdirSync(d, { recursive: true });
      dirs.add(d);
    }
    const from = join(tree, f);
    if (lstatSync(from).isSymbolicLink()) symlinkSync(readlinkSync(from), join(dest, f));
    else copyFileSync(from, join(dest, f), constants.COPYFILE_FICLONE);
  }
  return linkFarm(tree, dest);
}

let strace: boolean | null = null;
/** whether strace runs here (and may trace this process's children) */
export function haveStrace(): boolean {
  strace ??= spawnSync('strace', ['-f', '-qq', '-e', 'trace=none', 'true'], { stdio: 'ignore', timeout: 10000 }).status === 0;
  return strace;
}

/** the argv prefix that traces a job's failed file system calls into files `<prefix>.<tid>` */
export const traceArgv = (prefix: string): string[] => ['strace', '-ff', '-qq', '--seccomp-bpf', '-Z', '-y', '-s', '4096', '-e', 'trace=%file', '-o', prefix];

/** a quoted string of strace's output, unescaped */
function unquote(s: string): string {
  return s.replace(/\\(x[0-9a-fA-F]{2}|[0-7]{1,3}|.)/g, (_, e: string) =>
    e[0] === 'x' ? String.fromCharCode(parseInt(e.slice(1), 16)) : /^[0-7]/.test(e) ? String.fromCharCode(parseInt(e, 8)) : e === 'n' ? '\n' : e === 't' ? '\t' : e,
  );
}

/** the paths a trace's failed calls named (absolute; a relative one against its directory descriptor, else `cwd`) */
export function missedPaths(text: string, cwd: string): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    if (!/= -1 (ENOENT|ENOTDIR) /.test(line)) continue;
    // `-y` decodes a directory descriptor as its path, AT_FDCWD too (strace 6: `AT_FDCWD</dir>`)
    const m = /^\w+\((?:(?:AT_FDCWD(?:<([^>]*)>)?|\d+<([^>]*)>), )?"((?:[^"\\]|\\.)*)"/.exec(line.replace(/^\d+\s+/, ''));
    if (!m) continue;
    const p = unquote(m[3]!);
    out.push(isAbsolute(p) ? p : resolve(m[1] ?? m[2] ?? cwd, p));
  }
  return out;
}

/** the files and directories of the tree (`all`, relative) that a job running in the sparse tree `root` missed: what it
 * read outside its inputs. `links` maps node_modules' workspace links to their workspaces. */
export function outsideReads(missed: string[], root: string, all: string[], declared: Set<string>, links: Map<string, string>): string[] {
  const files = new Set(all);
  const parents = (list: Iterable<string>) => {
    const out = new Set<string>();
    for (const f of list) for (let i = f.indexOf('/'); i > 0; i = f.indexOf('/', i + 1)) out.add(f.slice(0, i));
    return out;
  };
  // a directory of the tree that holds none of the declared files (one that does is there)
  const have = parents(declared);
  const dirs = new Set([...parents(all)].filter(d => !have.has(d)));
  const found = new Set<string>();
  for (const p of missed) {
    let rel = relative(root, p);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) continue;
    // a module through a workspace link the sparse tree has no workspace for
    for (const [link, ws] of links)
      if (rel === link || rel.startsWith(`${link}/`)) {
        rel = `${ws}${rel.slice(link.length)}`;
        break;
      }
    if (rel.startsWith('node_modules/') || rel === 'node_modules') continue;
    if ((files.has(rel) || dirs.has(rel)) && !declared.has(rel)) found.add(rel);
  }
  return [...found].sort();
}

/** what a traced job missed: every `<prefix>.<tid>` file's failed calls, each path once (a build's traces miss
 * hundreds of thousands of paths, mostly the same include directories: no spread into push, whose arguments are on the
 * stack) */
export function readTraces(dir: string, base: string, cwd: string): string[] {
  const out = new Set<string>();
  if (!existsSync(dir)) return [];
  for (const f of readdirSync(dir)) if (f.startsWith(`${base}.`)) for (const p of missedPaths(readFileSync(join(dir, f), 'utf8'), cwd)) out.add(p);
  return [...out];
}

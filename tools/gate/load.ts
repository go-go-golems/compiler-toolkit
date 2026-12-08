// load.ts — a repository's .gate.d/ (docs/user-guide.md §2, docs/config-api.md; CTK-029 design-doc/02 §2, §4).
//
// What is loaded: every file directly in .gate.d/ named `NN-name.EXT` or `NN-name.local.EXT`, NN one or more digits,
// EXT js, ts, mjs or mts (Node strips TypeScript's types itself: no build step). Not subdirectories, not other files
// (a README, a helper a script imports): those are listed as ignored.
//
// The order: by NN compared as a number, so shared and `.local` files make one sequence; a tie by the rest of the name,
// alphabetically. A later file builds on, replaces or removes what earlier ones declared (config.ts).
//
// `.local` files are a worktree's own: git-ignored symlinks (`.gate.d/*.local.*`) into the worktree, usually its
// ticket's folder, where the file itself is committed with the ticket. `gate link FILE…|DIR` makes them, `gate unlink`
// removes them: merging the branch brings the ticket's files to main but no symlink, so main's gate never loads them.
//
// Each file's default export is a function of a GateConfig (config.ts); it may be async. A file is imported by its
// real path (a `.local` link's target), with its content's hash in the URL, so that its own relative imports resolve
// where it lives and a changed file is loaded again in the same process. Shared code is imported by name, not by a
// relative path: `import { ALL } from '#gate/lib.ts'`, a subpath import the repository's package.json declares
// (`"imports": { "#gate/*": "./.gate.d/*" }`), which Node resolves from the importing file's real path, so the same
// line works in .gate.d/ and in a ticket's folder (docs/config-api.md §1.1). A failed import says so.

import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync, symlinkSync, unlinkSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Builder, ConfigError } from './config.ts';
import type { Config, ConfigFile, GateConfig } from './config.ts';
import type { Workspace } from './select.ts';

export const CONFIG_DIR = '.gate.d';

/** where this copy of the gate is (the package's directory) */
export const TOOL_DIR = dirname(fileURLToPath(import.meta.url));

/** `NN-name.EXT`, `NN-name.local.EXT`: the number, the rest of the name, and whether it is `.local` */
const NAME = /^(\d+)-(.+?)(\.local)?\.(js|ts|mjs|mts)$/;

export function parseName(name: string): { n: number; rest: string; local: boolean } | null {
  const m = NAME.exec(name);
  return m ? { n: Number(m[1]), rest: name.slice(m[1]!.length + 1), local: !!m[3] } : null;
}

/** the nearest directory at or above `from` that holds a .gate.d/ */
export function findRoot(from: string = process.cwd()): string {
  for (let d = resolve(from); ; d = dirname(d)) {
    if (existsSync(join(d, CONFIG_DIR)) && statSync(join(d, CONFIG_DIR)).isDirectory()) return d;
    if (dirname(d) === d) throw new ConfigError(`no ${CONFIG_DIR}/ at or above ${from}: the gate is configured by numbered scripts there (the gate's docs/user-guide.md §2 and docs/config-api.md)`);
  }
}

export interface Listed {
  files: (ConfigFile & { path: string })[];
  ignored: string[];
}

/** the files .gate.d/ would load, in order, with their content; and what it would not load */
export function listConfig(root: string): Listed {
  const dir = join(root, CONFIG_DIR);
  const files: (ConfigFile & { path: string; n: number; rest: string })[] = [];
  const ignored: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    const l = lstatSync(p);
    const parsed = parseName(name);
    if (l.isDirectory()) {
      ignored.push(`${name}/ (a directory: not loaded)`);
      continue;
    }
    if (!parsed) {
      ignored.push(`${name} (not NN-name.{js,ts,mjs,mts})`);
      continue;
    }
    let target: string | undefined;
    if (l.isSymbolicLink()) {
      const t = readlinkSync(p);
      const abs = isAbsolute(t) ? t : resolve(dir, t);
      if (!existsSync(abs)) throw new ConfigError(`${CONFIG_DIR}/${name} points at ${t}, which does not exist (gate unlink ${name})`);
      target = relative(root, abs).startsWith('..') ? abs : relative(root, abs);
    }
    const text = readFileSync(p, 'utf8');
    files.push({ name, local: parsed.local, ...(target ? { target } : {}), sha256: createHash('sha256').update(text).digest('hex'), text, path: realpathSync(p), n: parsed.n, rest: parsed.rest });
  }
  files.sort((a, b) => a.n - b.n || (a.rest < b.rest ? -1 : a.rest > b.rest ? 1 : 0));
  return { files: files.map(({ n: _, rest: __, ...f }) => f), ignored };
}

export interface LoadOptions {
  /** the repository's workspaces (default: read from its package.json) */
  workspaces?: Workspace[];
}

/** run .gate.d/'s scripts in order and check the result */
export async function loadConfig(root: string, o: LoadOptions = {}): Promise<Config> {
  const { files, ignored } = listConfig(root);
  const b = new Builder(root);
  const api: GateConfig = b.api();
  for (const f of files) {
    b.file = f.name;
    let mod: { default?: unknown };
    try {
      mod = (await import(`${pathToFileURL(f.path).href}?sha256=${f.sha256.slice(0, 16)}`)) as { default?: unknown };
    } catch (e) {
      throw new ConfigError(`${CONFIG_DIR}/${f.name}: ${(e as Error).message.split('\n')[0]}${importHint(f, e as Error & { code?: string })}`);
    }
    if (typeof mod.default !== 'function') throw new ConfigError(`${CONFIG_DIR}/${f.name}: its default export is not a function of the configuration (export default (g: GateConfig) => { … })`);
    try {
      await (mod.default as (g: GateConfig) => unknown)(api);
    } catch (e) {
      if (e instanceof ConfigError) throw e;
      throw new ConfigError(`${CONFIG_DIR}/${f.name}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  b.file = '';
  return b.finish(
    files.map(({ path: _, ...f }) => f),
    ignored,
    o.workspaces,
  );
}

/** what to do about an import that failed: a `#` import the repository's package.json does not declare, or a `.local`
 * file's relative import (it resolves from the file's own directory, the ticket's, not from .gate.d/) */
function importHint(f: ConfigFile, e: Error & { code?: string }): string {
  if (e.code === 'ERR_PACKAGE_IMPORT_NOT_DEFINED')
    return ` (the repository's package.json declares no such subpath import: "imports": { "#gate/*": "./${CONFIG_DIR}/*" } lets every script import ${CONFIG_DIR}/'s shared code as #gate/NAME)`;
  if (e.code === 'ERR_MODULE_NOT_FOUND' && f.local && !/Cannot find (module|package) '#/.test(e.message))
    return ` (a linked file's relative imports resolve from its own directory, ${f.target ? `${dirname(f.target)}/` : 'where it lives'}, not from ${CONFIG_DIR}/: import ${CONFIG_DIR}/'s shared code by name, as '#gate/lib.ts')`;
  return '';
}

// ------------------------------------------------------------------ link and unlink

/** what `gate link` makes of a file: `NN-name.local.EXT` */
export function localName(file: string): string {
  const p = parseName(basename(file));
  if (!p) throw new ConfigError(`${file}: not NN-name.{js,ts,mjs,mts}: the number orders it among .gate.d/'s files`);
  if (p.local) return basename(file);
  const ext = basename(file).slice(basename(file).lastIndexOf('.'));
  return `${basename(file).slice(0, -ext.length)}.local${ext}`;
}

/** `gate link FILE…|DIR`: a `.local` symlink in .gate.d/ for each file (a directory: its gate/ files), relative, so the
 * worktree can move. A file must be inside the worktree; a file linked already is reported (`already`) and left as it
 * is, so linking a directory again links what is new in it (CTK-033 C10); a name taken by another file is refused. */
export function link(root: string, args: string[]): { name: string; target: string; already?: true }[] {
  const files: string[] = [];
  for (const a of args) {
    const abs = resolve(a);
    if (!existsSync(abs)) throw new ConfigError(`${a}: no such file or directory`);
    if (statSync(abs).isDirectory()) {
      const dir = existsSync(join(abs, 'gate')) && statSync(join(abs, 'gate')).isDirectory() ? join(abs, 'gate') : abs;
      const found = readdirSync(dir).filter(n => parseName(n) && statSync(join(dir, n)).isFile()).sort();
      if (!found.length) throw new ConfigError(`${a}: no NN-name.{js,ts,mjs,mts} files in ${relative(process.cwd(), dir) || '.'}`);
      files.push(...found.map(n => join(dir, n)));
    } else files.push(abs);
  }
  const real = realpathSync(root);
  const dir = join(root, CONFIG_DIR);
  const made: { name: string; target: string; already?: true }[] = [];
  const plan = files.map(f => {
    const r = relative(real, realpathSync(f));
    if (r.startsWith('..') || isAbsolute(r)) throw new ConfigError(`${f}: outside the worktree (${root}): gate link takes files inside it, so that they are committed with the branch`);
    if (r.startsWith(`${CONFIG_DIR}/`)) throw new ConfigError(`${f}: already in ${CONFIG_DIR}/`);
    const name = localName(f);
    const there = lstatSync(join(dir, name), { throwIfNoEntry: false });
    if (there) {
      // the same file, linked before: nothing to do
      const same = there.isSymbolicLink() && existsSync(join(dir, name)) && realpathSync(join(dir, name)) === realpathSync(f);
      if (!same) throw new ConfigError(`${CONFIG_DIR}/${name} exists already${there.isSymbolicLink() ? `, linked to ${readlinkSync(join(dir, name))}` : ''} (gate unlink ${name} first)`);
    }
    return { name, target: relative(dir, join(real, r)), rel: r, already: !!there };
  });
  const names = plan.map(p => p.name);
  const dup = names.find((n, i) => names.indexOf(n) !== i);
  if (dup) throw new ConfigError(`two files would be linked as ${dup}`);
  for (const p of plan) {
    if (p.already) {
      made.push({ name: p.name, target: p.rel, already: true });
      continue;
    }
    symlinkSync(p.target, join(dir, p.name));
    made.push({ name: p.name, target: p.rel });
  }
  return made;
}

/** `gate unlink [NAME…]`: remove `.local` symlinks of .gate.d/, the named ones (by their name or the linked file's) or all */
export function unlink(root: string, names: string[] = []): string[] {
  const dir = join(root, CONFIG_DIR);
  const locals = readdirSync(dir).filter(n => parseName(n)?.local && lstatSync(join(dir, n)).isSymbolicLink());
  const chosen = names.length
    ? names.map(n => {
        const want = basename(n);
        const hit = locals.find(l => l === want || l === (parseName(want) ? localName(want) : ''));
        if (!hit) throw new ConfigError(`no .local link ${want} in ${CONFIG_DIR}/ (${locals.join(', ') || 'none'})`);
        return hit;
      })
    : locals;
  for (const n of chosen) unlinkSync(join(dir, n));
  return chosen;
}

/** the first lines of every command: the files loaded, in order, the worktree's own marked with their targets */
export function describeConfig(c: Pick<Config, 'files' | 'root'>): string[] {
  const local = c.files.filter(f => f.local);
  const names = c.files.map(f => (f.local ? `${f.name} -> ${f.target ?? '?'}` : f.name));
  return [`config: ${CONFIG_DIR}/ ${names.join(', ')}${local.length ? ` (${local.length} .local: this worktree's own)` : ''}`];
}

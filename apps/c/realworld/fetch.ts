// fetch.ts — a project's archives into $CTK_THIRD_PARTY: each downloaded once into archives/ (curl, https only, or
// file: for the tests), its sha256 checked against the manifest (a different archive is deleted and refused), and
// extracted with tar or unzip into a new empty directory, the manifest's patches applied (patch -p1, in the source
// tree), renamed to <name>-<version>/ (-patched-<hash> with patches) when complete. Nothing the archive holds is run;
// symbolic links that point out of the extraction are removed, so that reading the tree reads nothing else. An
// extraction that exists is reused (delete it to extract again).

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { archiveName, pathOf, thirdParty } from './manifest.ts';
import type { Project } from './manifest.ts';

export function sha256(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/** download `url` to `file` (through a temporary name); https (or file:, for tests) only */
function download(url: string, file: string): void {
  const tmp = `${file}.part`;
  rmSync(tmp, { force: true });
  execFileSync('curl', ['-fsSL', '--proto', '=https,file', '--proto-redir', '=https', '--max-redirs', '5', '--retry', '2', '-o', tmp, url], { stdio: ['ignore', 'ignore', 'pipe'] });
  renameSync(tmp, file);
}

/** remove symbolic links whose target is outside `root` (or absolute); returns what was removed */
function pruneLinks(root: string): string[] {
  const removed: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const st = lstatSync(p);
      if (st.isSymbolicLink()) {
        const target = readlinkSync(p);
        const to = resolve(dirname(p), target);
        if (target.startsWith('/') || !(to === root || to.startsWith(root + '/'))) {
          unlinkSync(p);
          removed.push(`${p} -> ${target}`);
        }
      } else if (st.isDirectory()) walk(p);
    }
  };
  walk(root);
  return removed;
}

/** extract `archive` into the new empty directory `into` (tar for .tar.gz/.tgz/.tar.xz/.tar, unzip for .zip) */
function extract(archive: string, into: string): void {
  mkdirSync(into);
  if (/\.zip$/i.test(archive)) execFileSync('unzip', ['-q', archive, '-d', into], { stdio: ['ignore', 'ignore', 'pipe'] });
  // GNU tar refuses members with `..` and strips leading `/`; no owners or permissions from the archive
  else execFileSync('tar', ['-xf', archive, '-C', into, '--no-same-owner', '--no-same-permissions'], { stdio: ['ignore', 'ignore', 'pipe'] });
}

export interface FetchResult {
  /** what happened, one line each */
  log: string[];
}

/** the project's archives downloaded, checked and extracted into p.extract */
export function fetchProject(p: Project, opts: { thirdParty?: string; offline?: boolean } = {}): FetchResult {
  const tp = opts.thirdParty ?? thirdParty();
  const archives = join(tp, 'archives');
  mkdirSync(archives, { recursive: true });
  const log: string[] = [];
  const files: string[] = [];
  for (const a of p.m.archives) {
    const file = join(archives, archiveName(a));
    if (!existsSync(file)) {
      if (opts.offline) throw new Error(`${p.m.name}: ${file} is not downloaded (offline)`);
      download(a.url, file);
      log.push(`downloaded ${a.url}`);
    }
    const got = sha256(file);
    if (got !== a.sha256) {
      rmSync(file, { force: true });
      throw new Error(`${p.m.name}: ${a.url}: sha256 ${got}, the manifest says ${a.sha256}; the archive was deleted`);
    }
    log.push(`sha256 ok: ${archiveName(a)}`);
    files.push(file);
  }
  if (existsSync(p.extract)) {
    log.push(`extracted already: ${p.extract}`);
    return { log };
  }
  const tmp = `${p.extract}.tmp-${process.pid}`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp);
  try {
    files.forEach((f, i) => extract(f, join(tmp, String(i))));
    // one archive: its contents are the extraction; several: each in its own directory 0, 1, …
    const top = files.length === 1 ? join(tmp, '0') : tmp;
    for (const r of pruneLinks(top)) log.push(`removed a symbolic link out of the tree: ${r}`);
    for (const x of p.m.patches ?? []) {
      const file = pathOf(p, x);
      try {
        // --batch: no questions; --forward: a patch that seems applied already is an error, not a reversal
        execFileSync('patch', ['-p1', '--batch', '--forward', '--no-backup-if-mismatch', '-r', '-', '-d', join(top, p.m.root), '-i', file], { stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (e) {
        const out = String((e as { stdout?: Buffer }).stdout ?? '').trim().split('\n').slice(-2).join(' ');
        throw new Error(`${p.m.name}: ${x} does not apply: ${out}`);
      }
      log.push(`applied ${x}`);
    }
    renameSync(top, p.extract);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  log.push(`extracted into ${p.extract}`);
  return { log };
}

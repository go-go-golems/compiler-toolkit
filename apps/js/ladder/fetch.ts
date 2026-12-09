// fetch.ts — the ladder's packages (manifest.json) into the third-party directory ($CTK_THIRD_PARTY, else _third_party
// beside the repository): each tarball downloaded once into archives/ (curl, https only) and checked against its pinned
// sha256 (a different archive is deleted and refused), then all of them extracted into a new directory,
// ctk-js-ladder-<pin>/node_modules/<name>/, renamed into place when complete. <pin> is the first 12 digits of the
// sha256 of the packages' pins, so a changed manifest makes a directory of its own. Nothing a tarball holds is run.
// It exits 0 when everything is in place, so the gate runs it before every job of the ladder (the fetch `js-ladder`).
//
//   node ladder/fetch.ts            fetch, and print the node_modules directory
//   node ladder/fetch.ts --offline  only check what is there

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { thirdParty } from '../src/capture.ts';

export interface Package {
  name: string;
  version: string;
  url: string;
  sha256: string;
}
export interface Rung {
  name: string;
  packages: string[];
  /** module names the driver requires for files of its packages that the packages' exports do not name: each to its
   * path under node_modules */
  alias?: Record<string, string>;
}
export interface Manifest {
  packages: Package[];
  rungs: Rung[];
}

export const LADDER = dirname(fileURLToPath(import.meta.url));
export const MANIFEST: Manifest = JSON.parse(readFileSync(join(LADDER, 'manifest.json'), 'utf8'));

/** the pin of the whole ladder's data: what the gate's data pins name it by (.gate.d/02-data.ts) */
export function ladderPin(m: Manifest = MANIFEST): string {
  return createHash('sha256')
    .update(m.packages.map(p => `${p.name}@${p.version}:${p.sha256}`).join('\n'))
    .digest('hex');
}
/** the extraction's directory name under the third-party directory */
export const ladderDir = (m: Manifest = MANIFEST): string => `ctk-js-ladder-${ladderPin(m).slice(0, 12)}`;

const sha256 = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex');

/** the packages in place: their node_modules directory */
export function fetchLadder(opts: { thirdParty?: string; offline?: boolean; log?: (s: string) => void } = {}): string {
  const tp = opts.thirdParty ?? thirdParty();
  const log = opts.log ?? (() => {});
  const root = join(tp, ladderDir());
  const modules = join(root, 'node_modules');
  if (MANIFEST.packages.every(p => existsSync(join(modules, p.name, 'package.json')))) return modules;
  if (opts.offline) throw new Error(`the ladder's packages are not in ${root} (offline): run node ladder/fetch.ts`);
  const archives = join(tp, 'archives');
  mkdirSync(archives, { recursive: true });
  for (const p of MANIFEST.packages) {
    const file = join(archives, `${p.name}-${p.version}.tgz`);
    if (!existsSync(file)) {
      const part = `${file}.${process.pid}.part`;
      execFileSync('curl', ['-fsSL', '--proto', '=https', '--proto-redir', '=https', '--max-redirs', '5', '--retry', '2', '-o', part, p.url], { stdio: ['ignore', 'ignore', 'inherit'] });
      renameSync(part, file);
      log(`downloaded ${p.url}`);
    }
    const got = sha256(file);
    if (got !== p.sha256) {
      rmSync(file, { force: true });
      throw new Error(`${p.name}@${p.version}: sha256 ${got}, the manifest says ${p.sha256}; the archive was deleted`);
    }
  }
  // all packages into a new directory, renamed into place: two fetches at once both succeed
  const tmp = join(tp, `.${ladderDir()}.${process.pid}`);
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(join(tmp, 'node_modules'), { recursive: true });
  for (const p of MANIFEST.packages) {
    const into = join(tmp, 'unpack', p.name);
    mkdirSync(into, { recursive: true });
    // GNU tar refuses members with `..` and strips a leading `/`; npm's tarballs hold one directory, package/
    execFileSync('tar', ['-xzf', join(archives, `${p.name}-${p.version}.tgz`), '-C', into, '--no-same-owner', '--no-same-permissions'], { stdio: ['ignore', 'ignore', 'inherit'] });
    renameSync(join(into, 'package'), join(tmp, 'node_modules', p.name));
  }
  rmSync(join(tmp, 'unpack'), { recursive: true, force: true });
  try {
    renameSync(tmp, root);
  } catch (e) {
    if (!MANIFEST.packages.every(p => existsSync(join(modules, p.name, 'package.json')))) throw e;
    rmSync(tmp, { recursive: true, force: true });
  }
  log(`extracted into ${root}`);
  return modules;
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  console.log(fetchLadder({ offline: process.argv.includes('--offline'), log: s => console.error(s) }));
}

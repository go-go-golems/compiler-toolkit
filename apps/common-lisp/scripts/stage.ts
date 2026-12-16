/** Materialize a private source distribution. npm ci owns link creation and
 * dependency version checks. No packages are downloaded by this command. */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { embedLibrary } from './embed-library.ts';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const application = 'apps/common-lisp';
const read = (path: string) => readFileSync(join(repo, path));
const json = (path: string) => JSON.parse(read(path).toString());
const sha = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

function stage(destination: string) {
  const lock = json('package-lock.json');
  if (lock.lockfileVersion !== 3) throw Error('expected npm lockfile version 3');
  const files = new Map<string, Buffer>();
  const put = (path: string, data: unknown) => files.set(path, Buffer.from(JSON.stringify(data, null, 2) + '\n'));
  const copy = (path: string) => files.set(path, read(path));
  function sources(dir: string) {
    for (const entry of readdirSync(join(repo, dir), { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) sources(path);
      else if (entry.isFile() && /\.(ts|c|h|lisp|json)$/.test(path)) copy(path);
      else throw Error('unexpected source input ' + path);
    }
  }

  const workspaces: string[] = [];
  const name = 'ctk-common-lisp-installation';
  const root = { name, workspaces };
  const packages: Record<string, unknown> = { '': root };
  function include(name: string) {
    const slot = 'node_modules/' + name;
    if (packages[slot]) return;
    const link = lock.packages[slot];
    if (!link?.link || !/^(apps|packages)\/[a-z0-9-]+$/.test(link.resolved))
      throw Error('expected a locked workspace for ' + name);
    const dir = link.resolved, locked = lock.packages[dir];
    const path = dir + '/package.json', pkg = json(path);
    const { version, license, engines, dependencies, type, exports } = pkg;
    if (pkg.name !== name || locked?.name !== name || locked.version !== version ||
        !isDeepStrictEqual(locked.dependencies, dependencies))
      throw Error('stale dependency metadata for ' + name + ' at ' + path);
    for (const field of ['peerDependencies', 'optionalDependencies', 'bundledDependencies', 'bundleDependencies'])
      if (pkg[field]) throw Error('unsupported ' + field + ' in ' + path);
    const entry = { name, version, license, engines, dependencies };
    const scripts = dir === application ? { repl: pkg.scripts.repl, 'embed-library': pkg.scripts['embed-library'] } : undefined;
    put(path, { ...entry, private: true, type, exports, scripts });
    workspaces.push(dir);
    packages[dir] = entry;
    packages[slot] = { resolved: dir, link: true };
    sources(dir + '/src');
    for (const dependency of Object.keys(dependencies ?? {}).sort()) include(dependency);
  }
  include('@go-go-golems/ctk-common-lisp');
  workspaces.sort();
  put('package.json', { ...root, private: true, type: 'module' });
  put('package-lock.json', { name, lockfileVersion: 3, requires: true, packages });
  sources(application + '/lib');
  copy(application + '/scripts/embed-library.ts');
  copy(application + '/examples/counter.lisp');
  copy('LICENSE');
  files.set('README.md', read(application + '/docs/install.md'));
  const embedded = application + '/src/world/library-sources.ts';
  if (files.get(embedded)?.toString() !== embedLibrary())
    throw Error('stale ' + embedded + ', run npm run embed-library -w apps/common-lisp');

  // Exclude host paths, timestamps and npm's generated installation metadata.
  // A fresh directory lets a failed write clean up only this invocation's files.
  mkdirSync(destination);
  try {
    const sums = [];
    for (const path of [...files.keys()].sort()) {
      const data = files.get(path)!;
      mkdirSync(dirname(join(destination, path)), { recursive: true });
      writeFileSync(join(destination, path), data);
      sums.push(sha(data) + '  ' + path + '\n');
    }
    const manifest = sums.join('');
    writeFileSync(join(destination, 'SHA256SUMS'), manifest);
    console.log(sha(manifest) + '  SHA256SUMS');
  } catch (error) {
    rmSync(destination, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv.length !== 3) throw Error('usage: node apps/common-lisp/scripts/stage.ts NEW-DIRECTORY');
stage(resolve(process.argv[2]));

// spec/data.ts — the spec suite's test data: where it is, and `npm run spec:fetch`, which puts it there.
//
// The data are the official WebAssembly spec tests converted by wabt's wast2json (one JSON script per .wast, one .wasm
// per module), as wazero's maintainers keep them in their repository: v1 is the spec at its wg-1.0 tag, v2 the 2.0
// draft of March 2024. We take the two testdata directories out of wazero's source release v1.9.0, a GitHub archive
// pinned by its sha256, and use nothing else from it: no Go, no wazero. The archive is downloaded once into
// $CTK_THIRD_PARTY/archives (shared with apps/c/realworld), checked, and only the two directories are extracted, into
// a new directory that is renamed into place when complete; anything there that is not a regular file is removed.
// Nothing in it is run: the runner parses the JSON and decodes the modules.
//
//   $CTK_SPEC_DIR                  a directory with v1/ and v2/ (the scripts), used as it is
//   $CTK_THIRD_PARTY/wasm-spectest-wazero-1.9.0/{v1,v2}   otherwise (default third-party directory: _third_party
//                                  beside the repository, as apps/c/realworld)
//
//   npm run spec:fetch             download (once), check and extract; prints the directory

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SPEC_DATA = {
  name: 'wasm-spectest-wazero-1.9.0',
  url: 'https://github.com/tetratelabs/wazero/archive/refs/tags/v1.9.0.tar.gz',
  archive: 'wazero-1.9.0.tar.gz',
  sha256: 'b294ef32baf69cb7ef9be85ecdfa13b0e59a4bac2f1ad58ec21231e7e0d592e0',
  /** the archive's directory of each suite (its first component is stripped with the rest) */
  members: {
    v1: 'wazero-1.9.0/internal/integration_test/spectest/v1/testdata',
    v2: 'wazero-1.9.0/internal/integration_test/spectest/v2/testdata',
  },
  /** files in each directory (JSON scripts and modules): the extraction is checked against them */
  files: { v1: 3103, v2: 6052 },
} as const;

/**
 * The exception-handling suite's data: the spec's `tag`, `throw`, `throw_ref` and `try_table` scripts, converted by
 * wabt's wast2json, as wazero's maintainers keep them for the 3.0 exception-handling proposal (wazero v1.12.0's
 * `internal/integration_test/spectest/exception-handling/testdata`). They are not in the v1 and v2 directories: those
 * are the 1.0 spec and the 2.0 draft, which have no exception handling.
 */
export const EH_DATA = {
  name: 'wasm-spectest-eh-wazero-1.12.0',
  url: 'https://github.com/tetratelabs/wazero/archive/refs/tags/v1.12.0.tar.gz',
  archive: 'wazero-1.12.0.tar.gz',
  sha256: '81afcc5576db589dda5403f71aa5ae2593222a7ba9671007484bf0ce6e21e7ba',
  /** the archive's directory of the scripts (its first component is stripped with the rest) */
  member: 'wazero-1.12.0/internal/integration_test/spectest/exception-handling/testdata',
  files: 40,
} as const;

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

/** $CTK_THIRD_PARTY, or _third_party beside the repository */
function thirdParty(): string {
  return process.env['CTK_THIRD_PARTY'] || join(REPO, '..', '_third_party');
}

/** the directory that holds v1/ and v2/ */
export function specRoot(): string {
  return process.env['CTK_SPEC_DIR'] || join(thirdParty(), SPEC_DATA.name);
}

/** the directory of a suite's scripts and modules; throws, saying how to fetch them, when they are not there */
export function specDir(suite: 'v1' | 'v2' | 'eh'): string {
  const dir = suite === 'eh' ? ehDir() : join(specRoot(), suite);
  if (!existsSync(dir)) throw new Error(`no spec test data in ${dir}: run \`npm run spec:fetch -w apps/wasm\` (or set CTK_SPEC_DIR)`);
  return dir;
}

/** the exception-handling scripts' directory: under the spec data's root (the `spec` fetch gets it too, so that a
 * suite that names the `spec` data finds it without a data name of its own) */
export function ehDir(): string {
  if (process.env['CTK_EH_SPEC_DIR']) return process.env['CTK_EH_SPEC_DIR'];
  return join(specRoot(), 'eh');
}

/** download (unless there), check and extract the data; returns what happened, one line each. An extraction that is
 * there already is checked against the files it must hold (a partial or altered one throws, saying what to remove). */
/** download (unless there) and check one archive; its path */
function archive(url: string, archiveName: string, sha256: string, log: string[]): string {
  const dir = join(thirdParty(), 'archives');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, archiveName);
  if (!existsSync(file)) {
    const part = `${file}.part`;
    rmSync(part, { force: true });
    execFileSync('curl', ['-fsSL', '--proto', '=https', '--proto-redir', '=https', '--max-redirs', '5', '--retry', '2', '-o', part, url], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    renameSync(part, file);
    log.push(`downloaded ${url}`);
  }
  const got = createHash('sha256').update(readFileSync(file)).digest('hex');
  if (got !== sha256) {
    rmSync(file, { force: true });
    throw new Error(`${url}: sha256 ${got}, expected ${sha256}; the archive was deleted`);
  }
  log.push(`sha256 ok: ${file}`);
  return file;
}

/** one archive's member directory into `into`, and the count of its files */
function extract(file: string, member: string, files: number, into: string, what: string, log: string[]): void {
  mkdirSync(into, { recursive: true });
  // GNU tar refuses members with `..` and strips a leading `/`; no owners or permissions from the archive
  execFileSync('tar', ['-xzf', file, '-C', into, '--no-same-owner', '--no-same-permissions', `--strip-components=${member.split('/').length}`, member], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (const f of readdirSync(into)) if (!lstatSync(join(into, f)).isFile()) rmSync(join(into, f), { recursive: true, force: true });
  const n = readdirSync(into).length;
  if (n !== files) throw new Error(`${member}: ${n} files, expected ${files}`);
  log.push(`${what}: ${n} files`);
}

/** the exception-handling scripts: download, check and extract; returns what happened, one line each */
export function fetchEhData(): string[] {
  const log: string[] = [];
  const root = ehDir();
  if (existsSync(root)) {
    const n = readdirSync(root).length;
    if (n !== EH_DATA.files && !process.env['CTK_EH_SPEC_DIR'])
      throw new Error(`${root}: ${n} files, expected ${EH_DATA.files}: remove ${root} and fetch again`);
    return [`extracted already: ${root}`];
  }
  if (process.env['CTK_EH_SPEC_DIR']) throw new Error(`CTK_EH_SPEC_DIR is ${root}, which does not exist`);
  mkdirSync(dirname(root), { recursive: true });
  const file = archive(EH_DATA.url, EH_DATA.archive, EH_DATA.sha256, log);
  const tmp = `${root}.tmp-${process.pid}`;
  rmSync(tmp, { recursive: true, force: true });
  try {
    extract(file, EH_DATA.member, EH_DATA.files, tmp, 'eh', log);
    mkdirSync(dirname(root), { recursive: true });
    renameSync(tmp, root);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  log.push(`extracted into ${root}`);
  return log;
}

export function fetchSpecData(): string[] {
  const log: string[] = [];
  const root = specRoot();
  if (existsSync(root)) {
    for (const suite of ['v1', 'v2'] as const) {
      const dir = join(root, suite);
      const n = existsSync(dir) ? readdirSync(dir).length : 0;
      if (n !== SPEC_DATA.files[suite] && !process.env['CTK_SPEC_DIR'])
        throw new Error(`${dir}: ${n} files, expected ${SPEC_DATA.files[suite]}: remove ${root} and fetch again`);
    }
    // the exception-handling scripts live under the same root, and are fetched when they are not there yet
    const eh = ehDir();
    if (!existsSync(eh) && !process.env['CTK_SPEC_DIR'] && !process.env['CTK_EH_SPEC_DIR']) {
      log.push(...fetchEhData());
      return log;
    }
    return [`extracted already: ${root}`];
  }
  const file = archive(SPEC_DATA.url, SPEC_DATA.archive, SPEC_DATA.sha256, log);
  const tmp = `${root}.tmp-${process.pid}`;
  rmSync(tmp, { recursive: true, force: true });
  try {
    for (const suite of ['v1', 'v2'] as const) extract(file, SPEC_DATA.members[suite], SPEC_DATA.files[suite], join(tmp, suite), suite, log);
    mkdirSync(dirname(root), { recursive: true });
    renameSync(tmp, root);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  log.push(`extracted into ${root}`);
  return log;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // `node src/spec/data.ts [eh]`: the v1 and v2 scripts (the default), or the exception-handling ones
  const eh = process.argv.includes('eh');
  for (const line of eh ? fetchEhData() : fetchSpecData()) console.error(line);
  console.log(eh ? ehDir() : specRoot());
}

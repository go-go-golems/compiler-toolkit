// spec/ehdata.ts — the exception-handling spec scripts: where they are, and `npm run spec:fetch-eh`, which puts them
// there (the `eh` suite of spec/main.ts).
//
// The data are the WebAssembly spec repository's own scripts for the proposal, at one revision: the four of its final
// form (test/core/exceptions: tag, throw, throw_ref, try_table) and the four of its legacy form
// (test/legacy/exceptions/core: rethrow, throw, try_catch, try_delegate, here legacy_*), each pinned by its sha256.
// They are text (.wast); the runner reads JSON scripts and binary modules, so the fetch converts them, as the v1/v2
// data were converted (spec/data.ts): the final form with wasm-tools (wabt's parser has no `rec` or typed
// references), the legacy form with wabt's wast2json (wasm-tools no longer parses the legacy folded `(do …)` form).
// Both converters are their projects' WASI builds, pinned by sha256 and run under node:wasi with the conversion's own
// directory as their only file system: nothing downloaded runs natively.
//
//   $CTK_EH_SPEC_DIR                     a directory with the converted scripts, used as it is
//   $CTK_THIRD_PARTY/<EH_DATA.name>      otherwise (default third-party directory: _third_party beside the repository)
//
//   npm run spec:fetch-eh                download, check and convert (once); prints the directory

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { thirdParty } from './data.ts';

const REVISION = '4be0857b2e017869ed4c1e7e834a08bdada5caf8';
const WASM_TOOLS = {
  version: '1.264.0',
  url: 'https://github.com/bytecodealliance/wasm-tools/releases/download/v1.264.0/wasm-tools-1.264.0-wasm32-wasip1.tar.gz',
  member: 'wasm-tools-1.264.0-wasm32-wasip1/wasm-tools.wasm',
  sha256: '0630ca1e849e59ef5bb1d977e83e75029f9cc0748d548521f6668be7db918462',
};
const WABT = {
  version: '1.0.38',
  url: 'https://github.com/WebAssembly/wabt/releases/download/1.0.38/wabt-1.0.38-wasi.tar.gz',
  member: 'wabt-1.0.38/bin/wast2json',
  sha256: 'dc7a9976d3cec50c79be57fe337380d9784a2454e83f687ecccc1350930472a9',
};
/** the final form's scripts (test/core/exceptions/NAME.wast) */
const FINAL: Record<string, string> = {
  tag: '5a81ade592600c64ccadd7b43725222cb717f9d4d0e07034cc96993146635914',
  throw: 'a0deb9073850b6b3fe2b6e8928fdf32a83a2d00b3e77744c9a81b10aa30f3bf8',
  throw_ref: '2ac0458916bd49ee0d6a82e2393deab7acfd42fa88c7423a82711e5ce9d172ca',
  try_table: '0193ebfa0f07b80e219f65078c3180f6d74bb6e6e0f54d9bf2a081bca9775e54',
};
/** the legacy form's scripts (test/legacy/exceptions/core/NAME.wast, here legacy_NAME) */
const LEGACY: Record<string, string> = {
  rethrow: '8ff83153a87153e4a1f5c0ba2afc1cd6dfd5132211e205b3ee45db67b3952a95',
  throw: 'dc9944deed90b68249a1272e91d3e134d08e75fa52aac6a309977874bb5d557b',
  try_catch: 'c461a059bb5ed2e324982562769cd7456da285110d22bf33e6c3dc426093bba5',
  try_delegate: 'a89308ba4f458d89bd290fb353ab0f63683d6793f9f7e229265cffd471f62b64',
};

export const EH_DATA = {
  name: `wasm-exceptions-${REVISION.slice(0, 12)}-wasm-tools-${WASM_TOOLS.version}-wabt-${WABT.version}`,
  /** every input's sha256, joined: the data's pin (.gate.d/02-data.ts) */
  sha256: [...Object.values(FINAL), ...Object.values(LEGACY), WASM_TOOLS.sha256, WABT.sha256].join('+'),
  /** the scripts, by the names the runner uses; a fixed list, so listing needs no data */
  scripts: [...Object.keys(FINAL), ...Object.keys(LEGACY).map(n => `legacy_${n}`)].sort(),
} as const;

/** the directory of the converted scripts */
export function ehDir(): string {
  return process.env['CTK_EH_SPEC_DIR'] || join(thirdParty(), EH_DATA.name);
}

function download(url: string, file: string, sha256: string): void {
  execFileSync('curl', ['-fsSL', '--proto', '=https', '--proto-redir', '=https', '--max-redirs', '5', '--retry', '2', '-o', file, url], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const got = createHash('sha256').update(readFileSync(file)).digest('hex');
  if (got !== sha256) throw new Error(`${url}: sha256 ${got}, expected ${sha256}`);
}

/** one member of a release archive, as `name` in `dir` */
function extract(archive: string, member: string, dir: string, name: string): void {
  const tmp = join(dir, `${name}.x`);
  mkdirSync(tmp);
  execFileSync('tar', ['-xzf', archive, '-C', tmp, '--no-same-owner', '--no-same-permissions', `--strip-components=${member.split('/').length - 1}`, member], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  renameSync(join(tmp, member.split('/').pop()!), join(dir, name));
  rmSync(tmp, { recursive: true, force: true });
  rmSync(archive);
}

/** run a WASI command (`tool`, a .wasm in `dir`) with `dir` as its only directory; returns its exit status */
function wasi(dir: string, tool: string, args: string[]): number {
  // loaded here, not at the top: node:wasi warns when it loads, and the gate's configuration imports this module
  const { WASI } = createRequire(import.meta.url)('node:wasi') as typeof import('node:wasi');
  const w = new WASI({ version: 'preview1', args: [tool, ...args], preopens: { '.': dir }, returnOnExit: true });
  // the host's WebAssembly (apps/wasm's types have no DOM library to name it)
  const { WebAssembly: Wasm } = globalThis as unknown as { WebAssembly: { Module: new (b: Uint8Array) => object; Instance: new (m: object, i: object) => object } };
  return w.start(new Wasm.Instance(new Wasm.Module(readFileSync(join(dir, tool))), w.getImportObject()) as Parameters<typeof w.start>[0]);
}

/** download, check and convert the scripts, unless they are there; returns what happened, one line each */
export function fetchEhData(): string[] {
  const root = ehDir();
  if (existsSync(join(root, 'complete'))) {
    const missing = EH_DATA.scripts.filter(s => !existsSync(join(root, `${s}.json`)));
    if (missing.length) throw new Error(`${root}: no ${missing.join(', ')}: remove ${root} and fetch again`);
    return [`converted already: ${root}`];
  }
  if (process.env['CTK_EH_SPEC_DIR']) throw new Error(`CTK_EH_SPEC_DIR=${root} holds no converted scripts (no ${join(root, 'complete')})`);
  const log: string[] = [];
  const tmp = `${root}.tmp-${process.pid}`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  try {
    download(WASM_TOOLS.url, join(tmp, 'wasm-tools.tgz'), WASM_TOOLS.sha256);
    extract(join(tmp, 'wasm-tools.tgz'), WASM_TOOLS.member, tmp, 'wasm-tools.wasm');
    download(WABT.url, join(tmp, 'wabt.tgz'), WABT.sha256);
    extract(join(tmp, 'wabt.tgz'), WABT.member, tmp, 'wast2json.wasm');
    log.push(`converters: wasm-tools ${WASM_TOOLS.version}, wabt ${WABT.version} (WASI builds, sha256 ok)`);
    const base = `https://raw.githubusercontent.com/WebAssembly/spec/${REVISION}/test`;
    for (const [name, sha256] of Object.entries(FINAL)) {
      download(`${base}/core/exceptions/${name}.wast`, join(tmp, `${name}.wast`), sha256);
      const status = wasi(tmp, 'wasm-tools.wasm', ['json-from-wast', `${name}.wast`, '--wasm-dir', '.', '-o', `${name}.json`]);
      if (status) throw new Error(`wasm-tools json-from-wast ${name}.wast exited ${status}`);
    }
    for (const [name, sha256] of Object.entries(LEGACY)) {
      download(`${base}/legacy/exceptions/core/${name}.wast`, join(tmp, `legacy_${name}.wast`), sha256);
      // --no-check: the scripts' invalid modules must reach the validator under test, not stop the conversion
      const status = wasi(tmp, 'wast2json.wasm', ['--enable-all', '--no-check', `legacy_${name}.wast`, '-o', `legacy_${name}.json`]);
      if (status) throw new Error(`wast2json legacy_${name}.wast exited ${status}`);
    }
    log.push(`${EH_DATA.scripts.length} scripts at ${REVISION}: ${readdirSync(tmp).length} files`);
    writeFileSync(join(tmp, 'complete'), `${REVISION}\n`);
    mkdirSync(dirname(root), { recursive: true });
    try {
      renameSync(tmp, root);
    } catch (e) {
      // another fetch got there first (two jobs at once): theirs is as good
      if (!existsSync(join(root, 'complete'))) throw e;
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  log.push(`converted into ${root}`);
  return log;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const line of fetchEhData()) console.error(line);
  console.log(ehDir());
}

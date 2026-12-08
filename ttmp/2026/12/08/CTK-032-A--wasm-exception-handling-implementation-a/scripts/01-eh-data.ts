import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const revision = '4be0857b2e017869ed4c1e7e834a08bdada5caf8';
const converter = '1.264.0';
const wabt = '1.0.38';
const wabtPin = 'dc7a9976d3cec50c79be57fe337380d9784a2454e83f687ecccc1350930472a9';
export const dataName = `wasm-exceptions-${revision.slice(0, 12)}-wasm-tools-${converter}-wabt-${wabt}`;
const upstream = {
  tag: '5a81ade592600c64ccadd7b43725222cb717f9d4d0e07034cc96993146635914',
  throw: 'a0deb9073850b6b3fe2b6e8928fdf32a83a2d00b3e77744c9a81b10aa30f3bf8',
  throw_ref: '2ac0458916bd49ee0d6a82e2393deab7acfd42fa88c7423a82711e5ce9d172ca',
  try_table: '0193ebfa0f07b80e219f65078c3180f6d74bb6e6e0f54d9bf2a081bca9775e54',
};
const legacy = {
  legacy_rethrow: '8ff83153a87153e4a1f5c0ba2afc1cd6dfd5132211e205b3ee45db67b3952a95',
  legacy_throw: 'dc9944deed90b68249a1272e91d3e134d08e75fa52aac6a309977874bb5d557b',
  legacy_try_catch: 'c461a059bb5ed2e324982562769cd7456da285110d22bf33e6c3dc426093bba5',
  legacy_try_delegate: 'a89308ba4f458d89bd290fb353ab0f63683d6793f9f7e229265cffd471f62b64',
};
const archives = {
  x86_64: 'cd8f0476b2cf39b5ea938b1617cfd26b288323049ba623db111b49da718fd4a1',
  aarch64: '1646cc35fb7c740c466595608588ee82e98b09f46b3976c6c79340c942df5bda',
};
export const pins = [...Object.values({ ...upstream, ...legacy, ...archives }), wabtPin].join('+');
export const scripts = Object.keys({ ...upstream, ...legacy });

function fetchPinned(url: string, path: string, sha256: string): void {
  execFileSync('curl', ['-fsSL', '--retry', '2', '--proto', '=https', '-o', path, url]);
  const bytes = readFileSync(path);
  const got = createHash('sha256').update(bytes).digest('hex');
  if (got !== sha256) throw new Error(`${url}: sha256 ${got}, expected ${sha256}`);
}

const legacyTools = new Map<string, WebAssembly.Module>();
export function runLegacyTool(dir: string, tool: 'wast2json' | 'wat2wasm', args: string[], output?: string): number {
  const { WASI } = createRequire(import.meta.url)('node:wasi') as typeof import('node:wasi');
  const path = join(dir, tool);
  let module = legacyTools.get(path);
  if (!module) {
    module = new WebAssembly.Module(readFileSync(path));
    legacyTools.set(path, module);
  }
  const preopens: Record<string, string> = { '.': dir };
  if (output) preopens['/output'] = output;
  const wasi = new WASI({ version: 'preview1', args: [tool, ...args], preopens, returnOnExit: true });
  return wasi.start(new WebAssembly.Instance(module, wasi.getImportObject()) as Parameters<WASI['start']>[0]);
}

export function fetchData(thirdParty: string): void {
  const root = resolve(thirdParty, dataName);
  if (existsSync(join(root, 'complete'))) return;
  mkdirSync(thirdParty, { recursive: true });
  const dir = mkdtempSync(`${root}.tmp-`);
  try {
    const arch = process.arch === 'x64' ? 'x86_64' : process.arch === 'arm64' ? 'aarch64' : null;
    if (!arch || process.platform !== 'linux') throw new Error('EH fixtures require Linux x86-64 or AArch64');
    const prefix = `wasm-tools-${converter}-${arch}-linux`;
    const archive = join(dir, 'converter.tgz');
    fetchPinned(`https://github.com/bytecodealliance/wasm-tools/releases/download/v${converter}/${prefix}.tar.gz`, archive, archives[arch]);
    execFileSync('tar', ['-xzf', archive, '-C', dir, '--strip-components=1', `${prefix}/wasm-tools`]);
    rmSync(archive);
    for (const [name, hash] of Object.entries(upstream)) {
      const wast = join(dir, `${name}.wast`);
      const url = `https://raw.githubusercontent.com/WebAssembly/spec/${revision}/test/core/exceptions/${name}.wast`;
      fetchPinned(url, wast, hash);
      execFileSync(join(dir, 'wasm-tools'), ['json-from-wast', wast, '--wasm-dir', dir, '-o', join(dir, `${name}.json`)]);
    }
    const wabtArchive = join(dir, 'wabt.tgz');
    const wabtPrefix = `wabt-${wabt}`;
    fetchPinned(`https://github.com/WebAssembly/wabt/releases/download/${wabt}/${wabtPrefix}-wasi.tar.gz`, wabtArchive, wabtPin);
    execFileSync('tar', ['-xzf', wabtArchive, '-C', dir, '--strip-components=2',
      `${wabtPrefix}/bin/wast2json`, `${wabtPrefix}/bin/wat2wasm`]);
    rmSync(wabtArchive);
    for (const [name, hash] of Object.entries(legacy)) {
      const url = `https://raw.githubusercontent.com/WebAssembly/spec/${revision}/test/legacy/exceptions/core/${name.slice(7)}.wast`;
      fetchPinned(url, join(dir, `${name}.wast`), hash);
      const status = runLegacyTool(dir, 'wast2json', ['--enable-all', '--no-check', `${name}.wast`, '-o', `${name}.json`]);
      if (status) throw new Error(`wast2json ${name} exited ${status}`);
    }
    writeFileSync(join(dir, 'complete'), revision);
    try {
      renameSync(dir, root);
    } catch (error) {
      if (!existsSync(join(root, 'complete'))) throw error;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv.includes('--fetch')) fetchData(process.env.CTK_THIRD_PARTY || resolve('..', '_third_party'));

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const revision = '4be0857b2e017869ed4c1e7e834a08bdada5caf8';
const converter = '1.264.0';
export const dataName = `wasm-exceptions-${revision.slice(0, 12)}-wasm-tools-${converter}`;
const upstream = {
  tag: '5a81ade592600c64ccadd7b43725222cb717f9d4d0e07034cc96993146635914',
  throw: 'a0deb9073850b6b3fe2b6e8928fdf32a83a2d00b3e77744c9a81b10aa30f3bf8',
  throw_ref: '2ac0458916bd49ee0d6a82e2393deab7acfd42fa88c7423a82711e5ce9d172ca',
  try_table: '0193ebfa0f07b80e219f65078c3180f6d74bb6e6e0f54d9bf2a081bca9775e54',
};
const archives = {
  x86_64: 'cd8f0476b2cf39b5ea938b1617cfd26b288323049ba623db111b49da718fd4a1',
  aarch64: '1646cc35fb7c740c466595608588ee82e98b09f46b3976c6c79340c942df5bda',
};
export const pins = Object.values({ ...upstream, ...archives }).join('+');
export const scripts = Object.keys(upstream);

function fetchPinned(url: string, path: string, sha256: string): Buffer {
  execFileSync('curl', ['-fsSL', '--retry', '2', '--proto', '=https', '-o', path, url]);
  const bytes = readFileSync(path);
  const got = createHash('sha256').update(bytes).digest('hex');
  if (got !== sha256) throw new Error(`${url}: sha256 ${got}, expected ${sha256}`);
  return bytes;
}

// Preserve source line numbers. These suites exercise EH without the tail-call, typed function-reference,
// or recursive/subtyped tag-type proposals. Ranges are against the exact source hashes above.
function scope(name: string, text: string): string {
  const lines = text.split('\n');
  if (name === 'tag') return lines.slice(0, 27).join('\n') + '\n';
  if (name === 'try_table') {
    for (const [first, last] of [[235, 252], [417, 418], [511, 586]])
      lines.fill('', first - 1, last);
  }
  return lines.join('\n');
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
      const original = fetchPinned(url, wast, hash);
      writeFileSync(wast, scope(name, original.toString('utf8')));
      execFileSync(join(dir, 'wasm-tools'), ['json-from-wast', wast, '--wasm-dir', dir, '-o', join(dir, `${name}.json`)]);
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

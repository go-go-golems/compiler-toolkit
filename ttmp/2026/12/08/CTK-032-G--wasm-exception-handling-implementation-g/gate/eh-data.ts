// Upstream Option B' landed the final exception opcodes. Use its proposal tests without the later GC cross-tests.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REVISION = '123ac59cb650e9537ce129bb2977243bcbe9a773';
export const SOURCES = {
  tag: 'cbb639fdcb74e8b891d986362c282e18024d1b1f083176062f0108ab1c1b0f5a',
  throw: 'a0deb9073850b6b3fe2b6e8928fdf32a83a2d00b3e77744c9a81b10aa30f3bf8',
  throw_ref: '577a4bdc3fb22331f4a2b50d025316f6a445dd261e12fe043eda8be4b822b42d',
  try_table: '40701196222555b0bb2563f5fc92569c6095b8da179d23287e721f6081ff36f4',
} as const;

const TOOL_VERSION = '1.245.1';
const TOOLS = {
  x64: { arch: 'x86_64', sha: 'b171e20fd107e63e89ef6c936b5581597666a086af677d7818de92b7cdd5a86d' },
  arm64: { arch: 'aarch64', sha: 'e01ef74b8e7b4a819d91122fdd87084fb25a938e4bfa4179cc5524b961468c85' },
} as const;
const INTEGRATION = new URL('./eh-integration.wast', import.meta.url);
export const SCRIPTS = [...Object.keys(SOURCES), 'eh-integration'].sort();
export const PIN = createHash('sha256')
  .update(JSON.stringify([REVISION, SOURCES, TOOL_VERSION, TOOLS]))
  .update(readFileSync(INTEGRATION))
  .digest('hex');
export const DATA = `wasm-spec-eh-g-${PIN.slice(0, 16)}`;

function download(url: string, path: string, expected: string): void {
  execFileSync('curl', ['-fsSL', '--retry', '2', '--proto', '=https', '--proto-redir', '=https', '-o', path, url]);
  const got = createHash('sha256').update(readFileSync(path)).digest('hex');
  if (got !== expected) throw new Error(`${url}: sha256 ${got}, expected ${expected}`);
}

function check(root: string): void {
  const manifest = join(root, '.manifest.json');
  if (existsSync(manifest)) {
    const files = JSON.parse(readFileSync(manifest, 'utf8')) as string[];
    if (SCRIPTS.every(name => files.includes(`${name}.json`)) && files.every(file => existsSync(join(root, file)))) return;
  }
  throw new Error(`incomplete EH test data: remove ${root} and fetch again`);
}

function fetchData(thirdParty: string): void {
  const root = join(thirdParty, DATA);
  if (existsSync(root)) return check(root);
  mkdirSync(thirdParty, { recursive: true });
  const tmp = mkdtempSync(join(thirdParty, `${DATA}.tmp-`));
  try {
    const tool = TOOLS[process.arch as keyof typeof TOOLS];
    if (!tool) throw new Error(`no pinned wasm-tools for ${process.arch}`);
    const stem = `wasm-tools-${TOOL_VERSION}-${tool.arch}-linux`;
    const archive = join(tmp, `${stem}.tar.gz`);
    download(`https://github.com/bytecodealliance/wasm-tools/releases/download/v${TOOL_VERSION}/${stem}.tar.gz`, archive, tool.sha);
    execFileSync('tar', ['-xzf', archive, '-C', tmp, '--no-same-owner', '--no-same-permissions', `${stem}/wasm-tools`]);
    const binary = join(tmp, stem, 'wasm-tools');
    const out = join(tmp, 'json');
    mkdirSync(out);
    const files: string[] = [];
    const convert = (name: string, source: string) => {
      const output = join(out, `${name}.json`);
      execFileSync(binary, ['json-from-wast', source, '--wasm-dir', out, '-o', output]);
      files.push(`${name}.json`, ...(JSON.parse(readFileSync(output, 'utf8')).commands as { filename?: string }[]).flatMap(c => c.filename ? [c.filename] : []));
    };
    for (const [name, sha] of Object.entries(SOURCES)) {
      const source = join(tmp, `${name}.wast`);
      download(`https://raw.githubusercontent.com/WebAssembly/spec/${REVISION}/test/core/${name}.wast`, source, sha);
      convert(name, source);
    }
    convert('eh-integration', fileURLToPath(INTEGRATION));
    writeFileSync(join(out, '.manifest.json'), JSON.stringify(files));
    check(out);
    try { renameSync(out, root); }
    catch (e) {
      if (!existsSync(root)) throw e;
      check(root);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const thirdParty = process.env.CTK_THIRD_PARTY;
  if (!thirdParty) throw new Error('the gate must supply CTK_THIRD_PARTY');
  fetchData(thirdParty);
}

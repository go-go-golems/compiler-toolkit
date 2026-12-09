// node22.ts — `npm run node22 -w apps/js`: install node v22.23.5, the node whose V8 (12.4.254.21) the bytecode table is
// for and the only one that can capture (capture.ts), into the third-party directory ($CTK_THIRD_PARTY, else
// _third_party beside the repository): nodejs.org's official build for this machine, checked against the sha256 of its
// SHASUMS256.txt pinned in node22.json (read 2026-12-08; CTK-038's scripts/01-fetch-node-22.23.5.sh, graduated), extracted into a
// new directory and renamed into place when complete, then checked to report that V8. It exits 0 when the node is in
// place already, so the gate runs it before every job that captures (.gate.d/02-data.ts, the fetch `node-22.23.5`).
// It prints the node's path.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NODE_RELEASE, nodeDir, thirdParty } from '../src/capture.ts';
import { V8_VERSION } from '../src/bytecodes.ts';

/** the archives' sha256s, by architecture (node22.json: the gate's data pins read it too) */
const PINS = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'node22.json'), 'utf8')) as { release: string; sha256: Record<string, string> };
if (PINS.release !== NODE_RELEASE) throw new Error(`node22.json pins node ${PINS.release}, capture.ts needs ${NODE_RELEASE}`);
export const NODE22_SHA256: Record<string, string> = PINS.sha256;

export function installNode22(tp: string = thirdParty()): string {
  const sha = NODE22_SHA256[process.arch];
  if (!sha) throw new Error(`no pinned node ${NODE_RELEASE} for ${process.arch}`);
  const dir = join(tp, nodeDir());
  const node = join(dir, 'bin', 'node');
  if (!existsSync(node)) {
    mkdirSync(tp, { recursive: true });
    const archive = join(tp, `${nodeDir()}.tar.xz.${process.pid}`);
    execFileSync('curl', ['-fsSL', '--proto', '=https', '--retry', '2', '-o', archive, `https://nodejs.org/dist/${NODE_RELEASE}/${nodeDir()}.tar.xz`], { stdio: ['ignore', 'ignore', 'inherit'] });
    const got = createHash('sha256').update(readFileSync(archive)).digest('hex');
    if (got !== sha) {
      rmSync(archive, { force: true });
      throw new Error(`${nodeDir()}.tar.xz: sha256 ${got}, pinned ${sha}; the archive was deleted`);
    }
    // extracted beside its final place and renamed into it: two fetches at once both succeed, one rename wins
    const tmp = join(tp, `.${nodeDir()}.${process.pid}`);
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp);
    execFileSync('tar', ['-xJf', archive, '-C', tmp, '--no-same-owner'], { stdio: ['ignore', 'ignore', 'inherit'] });
    rmSync(archive, { force: true });
    try {
      renameSync(join(tmp, nodeDir()), dir);
    } catch (e) {
      if (!existsSync(node)) throw e;
    }
    rmSync(tmp, { recursive: true, force: true });
  }
  const v8 = execFileSync(node, ['-p', 'process.versions.v8'], { encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '' } }).trim();
  if (!v8.startsWith(V8_VERSION)) throw new Error(`${node} has V8 ${v8}, not ${V8_VERSION}: remove ${dir} and fetch again`);
  return node;
}

if (process.argv[1] && import.meta.filename === process.argv[1]) console.log(installNode22());

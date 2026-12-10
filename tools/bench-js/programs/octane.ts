// octane.ts — the Octane benchmark files tools/bench-js's programs are made from (CTK-JS-016 design-doc/01 §2.1), from
// the archived chromium/octane repository at a pinned commit, into the third-party directory ($CTK_THIRD_PARTY, else
// _third_party beside the repository): each file downloaded once (curl, https only) and checked against its pinned
// sha256 (a different file is deleted and refused). Nothing downloaded is run here, and nothing of it is committed or
// published: DeltaBlue is GPL-2.0-or-later, so the files stay downloaded data (the user's decision, design §8 Q1). It
// exits 0 when everything is in place, so the gate runs it before every job that needs it (the fetch `js-octane`).
//
//   node tools/bench-js/programs/octane.ts            fetch, and print the directory
//   node tools/bench-js/programs/octane.ts --offline  only check what is there
//
// Licences (the files' headers): richards, splay BSD-3 (the V8 project); navier-stokes MIT (Oliver Hunt) and BSD (V8);
// crypto BSD-style (Tom Wu: keep the notice); deltablue GPL-2.0-or-later (V8, after Maloney and Wolczko's Smalltalk);
// LICENSE is the repository's BSD-3 licence.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** the third-party directory, as apps/js's capture.ts finds it (this file imports nothing of the repository: the gate's
 * fetch runs it with plain node) */
const thirdParty = (): string => process.env['CTK_THIRD_PARTY'] || join(resolve(dirname(fileURLToPath(import.meta.url)), '../../..'), '..', '_third_party');

export const OCTANE_COMMIT = '570ad1ccfe86e3eecba0636c8f932ac08edec517';
/** each file by its sha256, as pinned on 2026-12-10 */
export const OCTANE_FILES: Readonly<Record<string, string>> = {
  LICENSE: 'cf853177951c6de1b17c029b66edf71f8b194cca1722339a7b5def4e8165aaaa',
  'richards.js': '1246a64a24b931158bf01c24640343259fa74b0226e73bad630bd1f686aa0fa7',
  'deltablue.js': '6c4784e82f3e8f5c18306d289653d08b17b38838f1bac16b38611d7318fa5a36',
  'navier-stokes.js': '27926de809451c60b0c49a4185c08f97081310d0db166a30c1d202fb656556a2',
  'splay.js': 'f9a6a60d8f205908f5542ad1180abc1902dcdab3dcb4278017c5ce179ee123f7',
  'crypto.js': 'b01b6b3fe534327fdef05131162927bc5508f100a3208e185d0c5a4efb200a39',
};
/** the pin of the whole set: the gate's data pin (.gate.d/02-data.ts reads OCTANE_FILES from this file's text) */
export const octanePin = (): string => createHash('sha256').update(Object.entries(OCTANE_FILES).map(([f, s]) => `${f}:${s}`).join('\n')).digest('hex');
/** the directory under the third-party directory */
export const octaneDir = (): string => `ctk-js-octane-${OCTANE_COMMIT.slice(0, 7)}`;

const sha256 = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex');
const complete = (dir: string): boolean => Object.entries(OCTANE_FILES).every(([f, s]) => existsSync(join(dir, f)) && sha256(join(dir, f)) === s);

/** the Octane files in place: their directory */
export function fetchOctane(opts: { thirdParty?: string; offline?: boolean; log?: (s: string) => void } = {}): string {
  const dir = join(opts.thirdParty ?? thirdParty(), octaneDir());
  if (complete(dir)) return dir;
  if (opts.offline) throw new Error(`the Octane files are not in ${dir} (offline): run node tools/bench-js/programs/octane.ts`);
  mkdirSync(dir, { recursive: true });
  for (const [f, sum] of Object.entries(OCTANE_FILES)) {
    const out = join(dir, f);
    if (existsSync(out) && sha256(out) === sum) continue;
    // a part file of this process, renamed into place when it checks: two fetches at once both succeed
    const part = `${out}.${process.pid}.part`;
    execFileSync('curl', ['-fsSL', '--proto', '=https', '--proto-redir', '=https', '--max-redirs', '5', '--retry', '2', '-o', part, `https://raw.githubusercontent.com/chromium/octane/${OCTANE_COMMIT}/${f}`], { stdio: ['ignore', 'ignore', 'inherit'] });
    const got = sha256(part);
    if (got !== sum) {
      rmSync(part, { force: true });
      throw new Error(`octane ${f}: sha256 ${got}, pinned ${sum}; the download was deleted`);
    }
    renameSync(part, out);
    opts.log?.(`downloaded ${f}`);
  }
  return dir;
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  console.log(fetchOctane({ offline: process.argv.includes('--offline'), log: s => console.error(s) }));
}

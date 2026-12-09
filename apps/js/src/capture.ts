// capture.ts — run a program under node and keep what V8 prints: the bytecode of every function that ran, and the
// program's own output, which is the reference for ours (the oracle of the differential test). The only file here
// that starts a process.

import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { V8_VERSION } from './bytecodes.ts';

const DRIVER = join(dirname(fileURLToPath(import.meta.url)), 'driver.cjs');

export interface Capture {
  /** everything V8 printed: the listings and the %DebugPrint of the program's function */
  listing: string;
  /** what the program wrote to stdout, and to stderr */
  stdout: string;
  stderr: string;
  status: number | null;
}

export class VersionError extends Error {
  constructor(found: string) {
    super(`this importer reads the bytecode of V8 ${V8_VERSION} (node v22.23.5); this node has V8 ${found}`);
    this.name = 'VersionError';
  }
}

/** Refuse any V8 but the one the bytecode table was generated from. */
export function checkVersion(v8: string = process.versions.v8): void {
  if (v8 !== V8_VERSION && !v8.startsWith(V8_VERSION + '-')) throw new VersionError(v8);
}

/** the node release whose V8 the bytecode table is for, and its directory's name for this machine */
export const NODE_RELEASE = 'v22.23.5';
export const nodeDir = (arch: string = process.arch): string => `node-${NODE_RELEASE}-linux-${arch}`;
/** the repository's root (apps/js/src/../../..) */
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
/** the third-party directory, as the gate and apps/c/realworld use it: $CTK_THIRD_PARTY, else _third_party beside
 * the repository */
export const thirdParty = (): string => process.env['CTK_THIRD_PARTY'] || join(REPO, '..', '_third_party');

let found: string | undefined;
/**
 * The node that can capture (design §7.3): this process when it is that node; else the first of $CTK_JS_NODE, the
 * third-party directory's (tools/node22.ts installs it there) and ~/.cache/ctk-js's (CTK-038's fetch script) whose V8
 * is the table's. Null when there is none. A node found is remembered; a missing one is not, so one installed later
 * in the same process (installNode22) is found by the next call (PR #51 review).
 */
export function captureNode(): string | null {
  if (found !== undefined) return found;
  if (process.versions.v8.startsWith(V8_VERSION)) return (found = process.execPath);
  const candidates = [process.env['CTK_JS_NODE'], join(thirdParty(), nodeDir(), 'bin', 'node'), join(homedir(), '.cache', 'ctk-js', nodeDir(), 'bin', 'node')];
  for (const c of candidates) {
    if (!c || !existsSync(c)) continue;
    const r = spawnSync(c, ['-p', 'process.versions.v8'], { encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '' } });
    if (r.status === 0 && r.stdout.trim().startsWith(V8_VERSION)) return (found = c);
  }
  return null;
}

/** Run `program` (a path) under the node that can capture (captureNode). */
export function capture(program: string, opts: { timeout?: number } = {}): Capture {
  const node = captureNode();
  if (!node) throw new VersionError(`${process.versions.v8}, and no node ${NODE_RELEASE} was found ($CTK_JS_NODE, ${join(thirdParty(), nodeDir())}, ~/.cache/ctk-js; npm run node22 -w apps/js installs one)`);
  const dir = mkdtempSync(join(tmpdir(), 'ctk-js-'));
  const out = join(dir, 'stdout');
  const listing = join(dir, 'listing');
  // V8 prints through C stdio. Into a pipe that can lose text: node makes its stdout pipe non-blocking, and stdio drops
  // what a full non-blocking pipe refuses. A file never refuses, so V8's stdout is a file.
  const fd = openSync(listing, 'w');
  try {
    const r = spawnSync(node, ['--allow-natives-syntax', '--print-bytecode', '--single-threaded', DRIVER], {
      env: { ...process.env, CTK_PROGRAM: resolve(program), CTK_OUT: out, NODE_OPTIONS: '' },
      stdio: ['ignore', fd, 'pipe'],
      encoding: 'utf8',
      timeout: opts.timeout ?? 60000,
      maxBuffer: 1 << 28,
    });
    if (r.error) throw r.error;
    // latin1: V8 prints ASCII, except that a two-byte string's character may come out as its low byte, raw
    // (source.ts, printsAs); one byte per character keeps the line's length
    return { listing: readFileSync(listing, 'latin1'), stdout: readFileSync(out, 'utf8'), stderr: r.stderr, status: r.status };
  } finally {
    closeSync(fd);
    rmSync(dir, { recursive: true, force: true });
  }
}

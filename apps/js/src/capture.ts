// capture.ts — run a program under node and keep what V8 prints: the bytecode of every function that ran, and the
// program's own output, which is the reference for ours (the oracle of the differential test). The only file here
// that starts a process.

import { spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

/** Run `program` (a path) under this node. */
export function capture(program: string, opts: { timeout?: number } = {}): Capture {
  checkVersion();
  const dir = mkdtempSync(join(tmpdir(), 'ctk-js-'));
  const out = join(dir, 'stdout');
  const listing = join(dir, 'listing');
  // V8 prints through C stdio. Into a pipe that can lose text: node makes its stdout pipe non-blocking, and stdio drops
  // what a full non-blocking pipe refuses. A file never refuses, so V8's stdout is a file.
  const fd = openSync(listing, 'w');
  try {
    const r = spawnSync(process.execPath, ['--allow-natives-syntax', '--print-bytecode', '--single-threaded', DRIVER], {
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

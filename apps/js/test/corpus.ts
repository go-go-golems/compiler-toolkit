// The corpus: every program of corpus/, with the listing and the output node produced for it (npm run corpus). The
// tests read those files, so they run on any node. A test that needs V8 itself (a fresh capture, node's internal
// listings) runs only where the node is the one the bytecode table is for, and is skipped elsewhere.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { V8_VERSION, capture } from '../src/index.ts';
import type { Capture } from '../src/index.ts';

export const CORPUS = join(dirname(fileURLToPath(import.meta.url)), '..', 'corpus');
export const PROGRAMS = readdirSync(CORPUS).filter(f => f.endsWith('.js')).sort();

/** false, or why a test that captures cannot run here */
export const NO_CAPTURE =
  process.env['CTK_JS_CAPTURE'] === '0'
    ? 'captures are turned off (CTK_JS_CAPTURE=0)'
    : process.versions.v8.startsWith(V8_VERSION)
      ? false
      : `captures need V8 ${V8_VERSION} (node 22); this is ${process.versions.v8}`;

export interface Fixture {
  listing: string;
  stdout: string;
  /** the program's text: what the importer recovers inexact constants from (source.ts) */
  source: string;
}
export function fixture(program: string): Fixture {
  const base = join(CORPUS, program.slice(0, -3));
  return { listing: readFileSync(`${base}.listing`, 'utf8'), stdout: readFileSync(`${base}.stdout`, 'utf8'), source: readFileSync(`${base}.js`, 'utf8') };
}

const cache = new Map<string, Capture>();
/** a fresh capture, once per test process: only under the pinned node */
export function captured(program: string): Capture {
  let c = cache.get(program);
  if (!c) cache.set(program, (c = capture(join(CORPUS, program))));
  return c;
}

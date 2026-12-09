// out.ts — where this workspace's tests write their build outputs: apps/wasm/out/<checks mode>/…, so a test file run in
// both checks modes at once (the gate runs each file and mode as its own item, CTK-JS-010) never writes the same path
// from two processes. The shared native runtime and WASI host are built under a temporary name and renamed
// (src/native/build.ts), so files of one mode may share a directory; one file in two modes may not (PR #56's review).

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** the checks mode of this process, as the toolkit reads TK_CHECKS */
export const CHECKS_MODE = ((v: string | undefined) => (v !== undefined && v !== '' && v !== '0' && v !== 'false' ? 'checks-on' : 'checks-off'))(process.env['TK_CHECKS']);

/** apps/wasm/out/<checks mode>/<parts…> */
export const testOut = (...parts: string[]): string => join(dirname(fileURLToPath(import.meta.url)), '..', 'out', CHECKS_MODE, ...parts);

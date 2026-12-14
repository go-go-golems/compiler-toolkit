import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import { NATIVE_DIR } from '@go-go-golems/ctk-run/instance';
import { buildWasiHost, compileNative, runNative } from '@go-go-golems/ctk-run/native';
import { lower } from './mid.ts';
import type { Plan } from './plan.ts';

/** Compile once, launch a fresh native command for each image. Supply only
 * the Mid program for this plan. The caller owns the session until close(). */
export function nativeSession(plan: Plan, program: MidProgram = lower(plan)) {
  const { input, output } = plan.bounds;
  const Output = plan.algorithm.output;
  const pixels = (r: typeof input) => (r.x1 - r.x0) * (r.y1 - r.y0);
  const outputBytes = pixels(output) * Output.BYTES_PER_ELEMENT;
  // runNative in packages/run/src/run/native.ts sets spawnSync's maxBuffer.
  if (outputBytes > 1 << 28) throw new RangeError('image exceeds the native host output limit');

  const host = buildWasiHost(NATIVE_DIR);
  const dir = mkdtempSync(join(tmpdir(), 'ctk-image-'));
  const so = join(dir, 'filter.so');
  const close = () => rmSync(dir, { recursive: true, force: true });
  try {
    compileNative(program, so, NATIVE_DIR);
  } catch (error) {
    close();
    throw error;
  }

  function run(bytes: Uint8Array) {
    if (!(bytes instanceof Uint8Array) || bytes.length !== pixels(input)) {
      throw new RangeError('expected one byte per input pixel');
    }
    const { code, stdout, stderr, signal } = runNative(host, so, ['filter'], { stdin: bytes });
    if (code !== 0 || signal) {
      throw new Error(`native filter failed (${signal ?? code}) ${Buffer.from(stderr).toString('utf8').trim()}`);
    }
    if (stdout.byteLength !== outputBytes) throw new Error('incomplete native filter output');
    // Both native targets are little-endian. Copy the exact byte span since
    // a Node Buffer can start at an unaligned offset in a pooled allocation.
    return new Output(new Uint8Array(stdout).buffer);
  }
  return { run, close };
}

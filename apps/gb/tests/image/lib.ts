// lib.mjs — the host check of the image loader: an image placed by the C loader (image_tool, runtime/gb_image.c) at a
// base must be, region by region, the region encoded directly at base + its offset, and its block tables must point
// each block at its region's function.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildImage, readImage } from '../../compiler/image.ts';
import type { BuildOptions } from '../../compiler/image.ts';
import type { compileRegion } from '../../compiler/compile.ts';
import { encode } from '../../compiler/rv32/encode.ts';

/** what checkImage builds: the image's options without onRegion, and the bases to place it at */
export type CheckOptions = Omit<BuildOptions, 'onRegion'> & { bases?: number[] };
/** the image tool's answer: whether it exited 0, its output, its exit status when not */
export interface ToolResult { ok: boolean; out: string; status?: number | null }

export const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TOOL = join(repo, 'build', 'tests', 'image_tool');
export const OUT = join(repo, 'build', 'tests', 'image');
// runtime functions where the lab's firmware had them, and bases on both sides of them and off any round number
export const SYMS = { gb_read_slow: 0x480946fa, gb_write_slow: 0x48094a00 };
export const BASES = [0x4a000000, 0x4a123454, 0x40800000];
const hex = (x: number) => (x >>> 0).toString(16);

export function buildTool() {
  execFileSync('make', ['-s', '-C', repo, 'image-tool'], { stdio: 'inherit' });
}

export const tool = (...args: (string | number)[]): ToolResult => {
  try {
    return { ok: true, out: execFileSync(TOOL, args.map(String), { encoding: 'utf8' }).trim() };
  } catch (e) {
    const x = e as { stdout?: unknown; status?: number | null }; // (execFileSync's error: the child's output and status)
    return { ok: false, out: `${x.stdout ?? ''}`.trim(), status: x.status };
  }
};

// build the image and check the loader at every base; returns { image, stats, file, problems: [string] }
export function checkImage({ rom, regions, L, game, rvc = true, bases = BASES }: CheckOptions) {
  mkdirSync(OUT, { recursive: true });
  const kept: { r: ReturnType<typeof compileRegion>; off: number }[] = [];
  const { bytes, stats } = buildImage({ rom, regions, L, game, rvc, onRegion: (k, { r, off }) => kept.push({ r, off }) });
  const file = join(OUT, `${game}${rvc ? '' : '-norvc'}.gbimg`);
  writeFileSync(file, bytes);
  const image = readImage(bytes);
  const problems: string[] = [];
  const opened = tool('check', file);
  if (!opened.ok) problems.push(`loader refuses the image: ${opened.out}`);
  for (const base of bases) {
    const code = join(OUT, `${game}-${hex(base)}.code`);
    const blocks = join(OUT, `${game}-${hex(base)}.blocks`);
    const placed = tool('place', file, hex(base), hex(SYMS.gb_read_slow), hex(SYMS.gb_write_slow), code, blocks);
    if (!placed.ok) {
      problems.push(`place at ${hex(base)}: ${placed.out}`);
      continue;
    }
    const got = readFileSync(code);
    kept.forEach(({ r, off }, k) => {
      const want = encode(r.tm, r.fns, { base: base + off, syms: SYMS, rvc }).bytes;
      const have = got.subarray(off, off + want.length);
      if (want.length !== image.regions[k].len || Buffer.compare(Buffer.from(want), have) !== 0)
        problems.push(`base ${hex(base)} region ${k}: the placed code differs from the region encoded at ${hex(base + off)}`);
    });
    const lines = readFileSync(blocks, 'utf8').trim().split('\n');
    const want = image.blocks.map((b) => `${b.bank} ${b.pc} ${b.maxcyc} ${b.entry} ${hex(base + image.regions[b.region].fn)}`);
    if (lines.join('\n') !== want.join('\n')) problems.push(`base ${hex(base)}: the block tables differ from the image's blocks`);
  }
  return { image, stats, file, problems };
}

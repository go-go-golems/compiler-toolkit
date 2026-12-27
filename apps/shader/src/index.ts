export { knownBits, simplifyBits } from './bits.ts';
import { tk } from '@go-go-golems/compiler-toolkit';
import { check, optimize } from './ir.ts';
import type { Shader } from './ir.ts';
import { select, allocate } from './select.ts';
import { encode, lanePayload } from './xelp.ts';
import { spirv, wgsl } from './portable.ts';

export { scalar, kernel, demo, optimize } from './ir.ts';
export type { Body, Shader, Word } from './ir.ts';
export { readSpirv } from './read.ts';
export type { MapLayout } from './read.ts';
export { readSource } from './source.ts';
export { eu, select, heights, allocate } from './select.ts';
export { dispatch } from './xelp.ts';

/** Own a snapshot, compile only the requested path and retain the intermediate modules for inspection. */
export function compiler(source: Shader, policy = optimize) {
  const input = source.clone();
  return tk
    .graph('shader')
    .doc({ summary: 'One map shader with three targets. Read the stage graph before requesting code.' })
    .node('scalar', () => check(input))
    .node('optimized', ['scalar'], (m) => check(m.clone().apply(policy)))
    .node('spirv', ['optimized'], spirv)
    .node('wgsl', ['optimized'], wgsl)
    .node('selected', ['optimized'], (m) => select.run(m).apply(tk.seq(tk.std.cse, tk.std.dce, tk.std.verifySSA)))
    .node('allocated', ['selected'], (m) => allocate(m))
    .node('xelp', ['allocated'], (p) => encode(p))
    .node('xelpLanes', ['allocated'], lanePayload);
}

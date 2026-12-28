// compile.ts — the compiler as a toolkit stage graph. A client asks
// for the result it needs and the graph computes what that depends
// on, once: a page that draws a frequency response never builds an
// audio kernel.
//
//   source ─► kernel ─► opt ─┬─► plan ─┬─► listing
//                            │         ├─► js
//                            │         ├─► wasm
//                            │         ├─► simd     two lanes
//                            │         └─► points   two values of s
//                            ├─► simd32   four lanes of 32 bits
//                            ├─► glsl     H(s) for a fragment shader
//                            └─► wgsl     a compute shader
//
// The source is a netlist or JavaScript. The last three are for
// plane kernels; wgsl runs one invocation per copy of the circuit.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { Kernel } from './kernel.ts';
import { planeKernel, timeKernel } from './netlist.ts';
import type { Net, NetOptions, PlaneOptions } from './net.ts';
import { kernelFrom } from './front.ts';
import { optimize } from './passes.ts';
import type { PassReport } from './passes.ts';
import { plan } from './levels.ts';
import type { Plan } from './levels.ts';
import { lower } from './lower.ts';
import type { LowerOptions } from './lower.ts';
import { compiled } from './host.ts';
import type { Compiled } from './host.ts';
import { listing, toGLSL, toJS, toWGSL } from './print.ts';

export type Source =
  | { js: string; strictZero?: boolean }
  | { net: Net; opts: NetOptions; plane?: false }
  | {
      net: Net;
      opts: PlaneOptions;
      plane: true;
    };

export interface Optimized {
  kernel: Kernel;
  report: PassReport;
}

export function compiler(source: Source, block = 1024) {
  const target = (o: LowerOptions) => (k: Optimized) =>
    lower(k.kernel, { block, ...o });
  const g = tk
    .graph('circuit')
    .doc({
      summary: 'Compile a netlist or an audio kernel to code '
        + 'that is arithmetic only.',
    })
    .node('source', () => source)
    .node('kernel', ['source'], (s: Source): Kernel =>
      'js' in s
        ? kernelFrom(s.js)
        : s.plane
          ? planeKernel(s.net, s.opts)
          : timeKernel(s.net, s.opts)
    )
    .node('opt', ['kernel'], (k: Kernel): Optimized => {
      const kernel = { ...k, mod: k.mod.clone() };
      const strict = 'js' in source && source.strictZero;
      return { kernel, report: optimize(kernel.mod, strict) };
    })
    .node('plan', ['opt'], (o: Optimized): Plan => plan(o.kernel))
    .node('listing', ['opt', 'plan'], (o: Optimized, p: Plan) =>
      listing(o.kernel, p)
    )
    .node('js', ['opt', 'plan'], (o: Optimized, p: Plan) =>
      toJS(o.kernel, p)
    )
    .node('wasm', ['opt'], target({ shape: 'f64' }))
    .node('simd', ['opt'], target({ shape: 'f64x2' }))
    .node(
      'points',
      ['opt'],
      target({ shape: 'f64x2', pack: 'points' })
    )
    .node('simd32', ['opt'], target({ shape: 'f32x4' }))
    .node('glsl', ['opt', 'plan'], (o: Optimized, p: Plan) =>
      toGLSL(o.kernel, p)
    )
    .node('wgsl', ['opt', 'plan'], (o: Optimized, p: Plan) =>
      toWGSL(o.kernel, p)
    );
  const stages = g.stages();
  stages.get('source').doc({
    summary: 'A netlist with its probes, or JavaScript text.',
  });
  stages.get('kernel').doc({
    summary: 'One block of values, each with the rate of its leaves.',
  });
  stages.get('opt').output('Optimized kernel').doc({
    summary: 'Fold, simplify and share values on a private copy.',
  });
  stages.get('plan').output('Levels').doc({
    summary: 'Place each value once per knob, sample or try.',
  });
  stages.get('listing').output('Listing').doc({
    summary: 'The program, one short line per value.',
  });
  stages.get('js').output('JavaScript').doc({
    summary: 'A function to read. It computes the same bits.',
  });
  stages.get('wasm').output('WebAssembly').doc({
    summary: 'One 64-bit lane, for any kernel.',
  });
  stages.get('simd').output('WebAssembly, 2 copies').doc({
    summary: 'Two settings of a circuit side by side.',
  });
  stages.get('points').output('WebAssembly, 2 points').doc({
    summary: 'Two independent points side by side. Pad the last pair.',
  });
  stages.get('simd32').output('WebAssembly, 4 copies').doc({
    summary: 'Four 32-bit lanes, for plane kernels.',
  });
  stages.get('glsl').output('GLSL').doc({
    summary: 'H(s) for a fragment shader, for plane kernels.',
  });
  stages.get('wgsl').output('WGSL').doc({
    summary: 'A compute shader, for plane kernels.',
  });
  return g;
}

export type Target = 'wasm' | 'simd' | 'points' | 'simd32';
/** a request a worker can receive and an answer it can send */
export function compileFor(
  source: Source,
  target: Target = 'wasm',
  block = 1024
): Compiled {
  const g = compiler(source, block);
  return compiled(g.get('opt').kernel, g.get(target));
}

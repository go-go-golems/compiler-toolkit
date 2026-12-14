import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compile, nativeSession } from '../src/index.ts';
import type { Pipeline, Schedule } from '../src/index.ts';

interface Fixture {
  name: string;
  width: number;
  height: number;
  pipeline: Pipeline;
  input: number[];
  output: number[];
}
const { images }: { images: Fixture[] } =
  JSON.parse(readFileSync(new URL('pipelines.json', import.meta.url), 'utf8'));

test('compiled image loops match Halide across placements and signed output widths', () => {
  // One kernel per distinct loop shape. Strips split the asymmetric case
  // into complete bands and a partial final band. The mixed case shares P.
  const cases: [string, Schedule][] = [
    ['directional', { kind: 'inline' }],
    ['impulse', { kind: 'root' }],
    ['asymmetric', { kind: 'strip', rows: 2 }],
    ['asymmetric', { kind: 'rolling' }],
    ['directional', { kind: 'rolling', inline: ['B', 'D'] }],
  ];
  for (const [name, schedule] of cases) {
    const image = images.find(f => f.name === name)!;
    const { width, height, pipeline, input, output } = image;
    const graph = compile({ width, height }, schedule, pipeline);
    const session = nativeSession(graph.get('plan'), graph.get('mid'));
    try {
      const bytes = Uint8Array.from(input);
      assert.deepEqual(session.run(bytes), Int32Array.from(output), name + ' ' + schedule.kind);
      if (name === 'impulse') {
        // Moving the bottom-right impulse to top-left changes the
        // coefficient from 1 + 4 to 1 - 4. The compiled file is reused.
        assert.deepEqual(session.run(bytes.reverse()), Int32Array.of(-3 * 255));
      }
    } finally {
      session.close();
    }
  }
});

test('the native host transfers a multi-page byte view and all unsigned result pixels', () => {
  // A complete 256 x 256 output fills two Wasm pages. The two-pixel
  // halo puts even the byte input beyond a single 64 KiB page.
  const width = 256, height = 256;
  const plan = compile({ width, height }, { kind: 'rolling' }).get('plan');
  const session = nativeSession(plan);
  try {
    const src = new Uint8Array((width + 2) * (height + 2) + 1).subarray(1);
    assert.throws(() => session.run(src.subarray(1)), /one byte per input pixel/);
    src.fill(255);
    src[src.length - 1] = 0;
    const pixels = new Uint16Array(width * height).fill(9 * 255);
    pixels[pixels.length - 1] = 8 * 255;
    assert.deepEqual(session.run(src), pixels);
  } finally {
    session.close();
  }
});

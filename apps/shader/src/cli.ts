import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compiler, demo, kernel, readSource, readSpirv, dispatch } from './index.ts';

const [out, path] = process.argv.slice(2);
const graph = compiler(
  !path
    ? kernel(demo)
    : path.endsWith('.spv')
      ? readSpirv(readFileSync(path))
      : readSource(readFileSync(path, 'utf8'), path.endsWith('.wgsl') ? 'wgsl' : 'glsl'),
);
for (const name of ['scalar', 'optimized', 'selected'] as const) {
  console.log(name);
  console.log(String(graph.get(name)));
}
const plan = graph.get('allocated');
console.log('Peak temporary GRFs', plan.peak);
console.log('Xe-LP bytes', graph.get('xelp').length);
console.log('Example at i=1, x=2', graph.get('optimized').run('main', [1, 2]));
if (out) {
  mkdirSync(out, { recursive: true });
  const put = (file: string, data: Uint8Array | string) => writeFileSync(join(out, file), data);
  put('map.wgsl', graph.get('wgsl'));
  put('map.spv', graph.get('spirv'));
  put('map.xelp', graph.get('xelp'));
  const lanes = graph.get('xelpLanes');
  put('map.lanes.xelp', lanes.code);
  put('example.lanes.curbe', lanes.curbe);
  put('example.lanes.idd', lanes.dispatch(256, 0, 0).descriptor);
  const d = dispatch(256, 0, 0);
  put('example.idd', d.descriptor);
  put('example.load', d.load);
  put('example.walker', d.walker);
  console.log('Wrote shader files and example state fragments for 256 words with all offsets zero.');
}

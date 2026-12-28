// Point stage shared by the build-host compiler and the draw planner.
// Keep the source-site facts separate from the caller's live resources.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { DrawingSite } from './drawing.ts';

const axes = [['a','c','tx'], ['b','d','ty']] as const;
const canvas = ['a','b','c','d','tx','ty'];
const order = axes.flatMap(row => [...row.map(k => canvas.indexOf(k)), -1]);

function expression([x,y,t]: readonly string[], px: string, py: string) {
  return x + ' * ' + px + ' + ' + y + ' * ' + py + ' + ' + t;
}

export function affine() {
  const g = tk.graph('placement').doc({
    summary: 'Lower the same two ordered affine sums for CPU and vertex fetch.',
  }).node('axes', () => axes)
    .node('kernel', ['axes'], (rows: typeof axes) => [
      ...canvas.map(k => 'let ' + k + ' = 0; // @knob -4096 .. 4096'),
      'function tick(x, y) {',
      '  "use kernel";',
      '  return [' + rows.map(row => expression(row,'x','y')).join(', ') + '];',
      '}',
    ].join('\n'))
    .node('vertex', ['axes'], (rows: typeof axes) => {
      const code = rows.map((row, i) => expression(
        row.map((_, j) => 'row' + 'XY'[i] + '.' + 'xyz'[j]),
        'point.x', 'point.y'));
      return [
        '#version 450 core',
        'layout(location=0) in vec2 point;',
        'layout(location=1) in vec4 paint;',
        'layout(location=2) in vec4 rowX;',
        'layout(location=3) in vec4 rowY;',
        'layout(location=0) out vec4 color;',
        'void main() {',
        '    precise vec2 uv = vec2(' + code.join(',\n' + ' '.repeat(27)) + ');',
        '    gl_Position = vec4(floor(uv * 8.0 + 0.5) * 0.125, 0.0, 1.0);',
        '    color = paint;',
        '}',
        '',
      ].join('\n');
    });
  g.stages().get('kernel').doc({summary: 'Stateless circuit kernel in Canvas order.'});
  g.stages().get('vertex').doc({summary: 'F12 fixed-layout vertex source.'});
  return g;
}

export function writeRows(out: Float32Array, offset: number,
                          matrix: readonly number[]) {
  if (offset < 0 || !Number.isInteger(offset) || offset + 8 > out.length)
    throw Error('placement needs two rows');
  order.forEach((i, j) => { out[offset + j] = i < 0 ? 0 : matrix[i]; });
}

// All observations cover the same draw in microseconds. Total intervals
// include setup when cold. Never add overlapping GPU and service timers.
export interface Costs {
  direct: number;
  scalar?: number;
  paired?: number;
  resident?: number;
  upload?: number;
}

export interface Placement {
  geometry: number; // local mesh identity, including level and stroke changes
  revision: number;
  surface: number;
  epoch: number;
  paint: number;
  site: string;
}

export function choose(site: DrawingSite, key: Placement,
                       prior: Placement | undefined, us: Costs,
                       policy: 'fixed' | 'measured' = 'measured') {
  const keep = prior !== undefined && prior.revision === key.revision &&
    prior.geometry === key.geometry &&
    prior.surface === key.surface && prior.epoch === key.epoch &&
    prior.paint === key.paint && prior.site === key.site;
  const allowed = site.id === key.site && !!site.lineSample &&
    !site.control.length && !site.paint.includes('opaque');
  let target = 'direct', best = us.direct;
  for (const [name, time] of [
    ['scalar', us.scalar], ['paired', us.paired],
    ['vertex', allowed ? (keep ? us.resident : us.upload) : undefined],
  ] as const) {
    if (time !== undefined && time < best) {
      target = name;
      best = time;
    }
  }
  if (policy === 'fixed') target = allowed ? 'vertex' : 'direct';
  const commands = target === 'vertex'
    ? [...(keep ? [] : ['upload']), 'rows', 'instances', 'fence']
    : [target, 'indexed'];
  return { target, commands, keep: target === 'vertex' && keep };
}

// Emit the trusted driver fragment for one executed call. The caller
// executes the source guards and awaits each fragment in paint order.
// No program text or addresses cross the drawing service boundary.
export function dispatch(plan: ReturnType<typeof choose>) {
  if (plan.target !== 'vertex')
    return 'return cpu(' + JSON.stringify(plan.target) + ');';
  const fields = order.map(i => i < 0 ? '0' : 'matrix[' + i + ']');
  return [
    ...(plan.keep ? [] : ['await upload();']),
    'const placement = new Float32Array([' + fields.join(',') + ']);',
    'rows.put(0, new Uint8Array(placement.buffer));',
    'return await batch.instances(vertices, ids, count, rows, 1).run();',
  ].join('\n');
}

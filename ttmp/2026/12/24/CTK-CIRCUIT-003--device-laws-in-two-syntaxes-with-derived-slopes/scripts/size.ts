// Operations per level (knob/point/try/after), bytes of Wasm and tries
// per sample of every example with a part of three ends.
import * as ck from './src/index.ts';
import { circuit } from './test/reference.ts';
import { EXAMPLES, settings, signal } from './test/circuits.ts';
for (const [name, ex] of Object.entries(EXAMPLES)) {
  const c = circuit(); c.V('in', '0', signal);
  const probe = [ex.build(c, settings(ex)[0])];
  const net = c.net();
  if (!net.parts.some((p: any) => 'QJTP'.includes(p.kind))) continue;
  const g = ck.compiler({ net, opts: { probe } });
  const low = g.get('wasm');
  const r = ck.simulate(new ck.Engine(g.get('opt').kernel, low), [ck.knobsOf(net.parts)], { V0: signal }, { fs: 48000, n: 4800 });
  console.log([name, g.get('plan').counts.join('/'), low.wasm.length, r.tries.toFixed(3)].join('\t'));
}

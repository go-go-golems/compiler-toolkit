// bench.ts — milliseconds for one second of sound at 48 kHz: the
// reference simulator, and this compiler's targets, each the best
// of five. Reported, not gated.
//   npm run bench -w apps/circuit
import * as ck from '../src/index.ts';
import { circuit } from './reference.ts';
import { EXAMPLES, settings, signal } from './circuits.ts';

const FS = 48000;
const N = FS;
const x = Float64Array.from({ length: N + 1 }, (_, i) =>
  signal(i / FS)
);
// a table, so that the test signal costs nothing
const V0 = (t: number) => x[Math.round(t * FS)];

const best = (f: () => void, times = 5) => {
  let ms = Infinity;
  for (let i = 0; i < times; i++) {
    const t = performance.now();
    f();
    ms = Math.min(ms, performance.now() - t);
  }
  return ms;
};

const rows: Record<string, Record<string, number>> = {};

for (const [name, example] of Object.entries(EXAMPLES)) {
  const c = circuit();
  c.V('in', '0', V0);
  const probe = [example.build(c, settings(example)[0])];
  const net = c.net();
  const g = ck.compiler({ net, opts: { probe } });
  const k = g.get('opt').kernel;
  const one = new ck.Engine(k, g.get('wasm'));
  const two = new ck.Engine(k, g.get('simd'));
  const kn = ck.knobsOf(net.parts);
  const o = { fs: FS, n: N };
  const text = ck.compileJS(k);
  const js = () => {
    const state = Float64Array.from(k.shape.state);
    const guess = Float64Array.from(k.shape.guess);
    const y = [new Float64Array(1000)];
    for (let i = 0; i < N; i += 1000)
      text(
        1000,
        { ...kn, fs: FS, q: 2 },
        state,
        guess,
        [x.subarray(i, i + 1000)],
        y
      );
  };
  const round = (v: number) => Math.round(v * 10) / 10;
  rows[name] = {
    reference: round(best(() => c.run({ ...o, probe }), 2)),
    JavaScript: round(best(js)),
    wasm: round(best(() => ck.simulate(one, [kn], { V0 }, o))),
    'simd, each': round(
      best(() => ck.simulate(two, [kn, kn], { V0 }, o)) / 2
    ),
    bytes: g.get('wasm').wasm.length,
  };
}

console.table(rows);

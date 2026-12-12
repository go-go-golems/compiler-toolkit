// 09-apps-js-pgo-build.ts — CTK-JS-020 build diary step 5: apps/js's ours-pgo native builds (tools/bench-js's
// buildWorkload, CTK-JS-014: trained at the workload's train size on the ign interpreter) of six bench kernels at
// sizes callgrind can run QuickJS's interpreter on, and the same program texts for QuickJS (OUT/<name>-<N>.js).
// The kernels' timed sizes are bench-js's; this script lowers N in its own process only.
//   usage: node --conditions=ctk-source --stack-size=4000 --max-old-space-size=12000 09-apps-js-pgo-build.ts OUT
import { copyFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildWasiHost } from '@go-go-golems/ctk-wasm/run/native';
import { JS_WORKLOADS, buildWorkload, sizeOf, jsCommand } from '../../../../../../tools/bench-js/js.ts';

const out = resolve(process.argv[2] ?? 'out');
const SIZES: Record<string, number> = { loop: 1_000_000, fib: 8, gcd: 20_000, props: 40_000, nbody: 4000, strbuild: 200 };
mkdirSync(join(out, 'js', 'native'), { recursive: true });
buildWasiHost(join(out, 'js', 'native'));
for (const [name, n] of Object.entries(SIZES)) {
  const w = JS_WORKLOADS.find(x => x.name === name)!;
  (w as { n: number }).n = n;
  buildWorkload({ work: out, name, builds: ['ours-pgo'], check: false }, s => console.error(s));
  const s = sizeOf(w, n, 'run');
  copyFileSync(join(out, 'js', `${name}-${s.tag}.js`), join(out, `${name}-${n}.js`));
  const [cmd, args] = jsCommand(out, name, 'ours-pgo', s, 'node');
  console.log(`${name}-${n}\t${cmd} ${args.join(' ')}`);
}

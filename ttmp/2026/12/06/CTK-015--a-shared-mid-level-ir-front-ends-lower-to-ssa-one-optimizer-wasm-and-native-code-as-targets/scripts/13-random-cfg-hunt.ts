// 13-random-cfg-hunt.ts — the random CFGs of apps/wasm/test/structurize.test.ts, without the test runner: every graph
// up to N through the Wasm emitter, compared with mid's interpreter; prints the failing seeds, smallest graph first,
// and with SEED the mid function (after emission's changes) and its Wasm, to find what a change broke.
//
//   node --conditions=ctk-source --stack-size=4000 13-random-cfg-hunt.ts [N] [SEED]

import { emitWasmModule, encode, instrText } from '@go-go-golems/ctk-wasm';
import { compile, instantiate } from '../../../../../../apps/wasm/src/runtime.ts';
import { INPUTS, randomFunction, runAll, SHELL } from '../../../../../../apps/wasm/test/random-cfg.ts';

const N = Number(process.argv[2] ?? 3000);
const show = Number(process.argv[3] ?? 0);
const bad: [number, number][] = [];
for (let seed = show || 1; seed <= (show || N); seed++) {
  const mod = randomFunction(seed);
  const want = runAll(mod);
  const m2 = mod.clone();
  const { module } = emitWasmModule(SHELL, m2, { reducible: { mode: seed % 3 === 0 ? 'dispatch' : 'auto' } });
  const inst = instantiate(compile(encode(module)));
  const got = INPUTS.map(args => inst.invoke('f', args));
  if (JSON.stringify(got) !== JSON.stringify(want)) bad.push([seed, [...mod.fns[0].values()].length]);
  if (show) {
    console.log(String(m2.fns[0]));
    let d = 0;
    for (const i of module.codes[0].body) {
      if (i.op === 'end' || i.op === 'else') d--;
      console.log('  '.repeat(Math.max(0, d)) + instrText(i));
      if (['block', 'loop', 'if', 'else'].includes(i.op)) d++;
    }
    console.log('got', JSON.stringify(got), 'want', JSON.stringify(want));
  }
}
bad.sort((a, b) => a[1] - b[1]);
console.log(`${bad.length} failing; [seed, values], smallest first: ${JSON.stringify(bad.slice(0, 10))}`);

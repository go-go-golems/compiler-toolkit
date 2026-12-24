// 03-wasm-splitting.ts: how large the Wasm of an interpreter gets when every handler has its own switch, with the limit on
// each split alone, as before, and with the limit on their sum. From 11 handlers on, the former does not finish.
// From the root: node --conditions=ctk-source ttmp/2026/12/23/CTK-GOTO-001*/scripts/03-wasm-splitting.ts [MOST]
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { machineOf } from '../../../../../../packages/meaning/src/code.ts';
import { Dsp } from '../../../../../../packages/meaning/test/dsp.ts';
import { programOf } from './engines.ts';

const OPS = ['const', 'add', 'sub', 'mul', 'lt', 'and', 'shl', 'shr'], MOST = +(process.argv[2] ?? 10);
const bytes = (ops: string[], reducible: object): number => {
  const p = programOf(machineOf(Dsp as any, { ops }), { decode: 'each', next: 'own' });
  return encode(emitModule(p.module, p.ir.clone(), { reducible } as any).module).length;
};
for (let n = 1; ; n++) {
  const ops = OPS.slice(0, n), handlers = machineOf(Dsp as any, { ops }).forms.length;
  if (handlers > MOST) break;
  console.log(`${handlers} handlers: ${bytes(ops, { maxTotal: Infinity })} bytes with a limit on each split, ${bytes(ops, {})} with one on their sum`);
}

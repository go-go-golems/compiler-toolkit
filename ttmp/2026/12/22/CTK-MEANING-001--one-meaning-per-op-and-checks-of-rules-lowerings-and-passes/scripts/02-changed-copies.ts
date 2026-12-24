// 02-changed-copies.ts: is a proof worth more than testing? One instruction or constant in a copy of a random function
// is changed. Then the two are compared by 1,000 random inputs, by 1,000 inputs of which every second value is at an
// edge (0, -1, the largest number, …), and by `compare`.
// From the root: node --conditions=ctk-source ttmp/2026/12/22/CTK-MEANING-001*/scripts/02-changed-copies.ts [COPIES] [SEED]
import { compare } from '@go-go-golems/ctk-meaning';
import { random, sample } from '../../../../../../packages/meaning/src/compare.ts';
import { randomMid } from '../../../../../../packages/meaning/test/programs.ts';

const COPIES = +(process.argv[2] ?? 4000), pick = random(+(process.argv[3] ?? 1)), INPUTS = 1000;
const of = <T>(xs: readonly T[]): T => xs[pick(xs.length)];
/** what each instruction may be changed to: its likely mix-ups */
const OTHER: Record<string, string[]> = {
  add: ['sub', 'or', 'xor'], sub: ['add'], mul: ['add'], and: ['or', 'mul'], or: ['xor', 'add'], xor: ['or'],
  shl: ['rotl'], shr_s: ['shr_u'], shr_u: ['shr_s'], rotl: ['shl'],
  eq: ['ne', 'le_u'], ne: ['eq'], lt_s: ['le_s', 'lt_u'], lt_u: ['le_u', 'lt_s'], gt_s: ['ge_s', 'gt_u'], le_u: ['lt_u'], ge_s: ['gt_s'],
  div_s: ['div_u', 'shr_s'], div_u: ['div_s'], rem_s: ['rem_u'], rem_u: ['rem_s'],
};
const run = (mod: any, inputs: any[]): string => {
  try {
    return String(mod.run('f', inputs));
  } catch {
    return 'trap';
  }
};
const uniform = (type: string): any => (type === 'i64' ? BigInt.asIntN(64, (BigInt(pick(2 ** 32)) << 32n) | BigInt(pick(2 ** 32))) : pick(2 ** 32) | 0);

const c = { copies: 0, equal: 0, different: 0, unknown: 0, foundByRandom: 0, foundByEdges: 0, equalButDiffers: 0, ms: 0, slowest: 0 };
for (const wide of [false, true])
  for (let n = 0; n < COPIES; ) {
    const mod = randomMid(pick, { wide }), copy = mod.clone(), f = copy.fn('f') as any;
    const values = f.values().filter((v: any) => v.kind === 'i32.const' || OTHER[v.kind.replace('i32.', '')]);
    if (!values.length) continue;
    n++;
    const v = of<any>(values);
    if (v.kind === 'i32.const') v.replaceWith((b: any) => b['i32.const']((v.attrs.value + of([1, -1])) | 0));
    else v.replaceWith((b: any) => b[`i32.${of(OTHER[v.kind.slice(4)])}`](v.arg(0), v.arg(1)));
    const start = performance.now(), answer = compare(mod.fn('f') as any, f, { ms: 10_000 }), ms = performance.now() - start;
    c.copies++, c[answer.verdict]++, (c.ms += ms), (c.slowest = Math.max(c.slowest, ms));
    const types = f.params.map((p: any) => p.type);
    const differs = (next: (type: any) => any): boolean => {
      for (let k = 0; k < INPUTS; k++) {
        const inputs = types.map(next);
        if (run(mod, inputs) !== run(copy, inputs)) return true;
      }
      return false;
    };
    const [byRandom, byEdges] = [differs(uniform), differs(type => sample(type, pick))];
    if (answer.verdict === 'equal' && (byRandom || byEdges)) c.equalButDiffers++;
    if (answer.verdict === 'different') (c.foundByRandom += +byRandom), (c.foundByEdges += +byEdges);
  }
console.log(JSON.stringify({ ...c, ms: +(c.ms / c.copies).toFixed(1), slowest: Math.round(c.slowest) }));

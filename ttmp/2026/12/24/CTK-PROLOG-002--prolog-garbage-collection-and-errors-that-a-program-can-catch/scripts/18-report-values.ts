// Values for the project report: the side area when the goal of a catch/3 inside of a findall/3 throws.
//   node --conditions=ctk-source --stack-size=4000 scripts/18-report-values.ts
import { answers, engines, prolog, writeq } from '../../../../../../apps/prolog/src/index.ts';

const what = (at: Record<string, number>, names: readonly { name: string }[], x: number) => {
  const tag = x & 3, low = x & 15, where = (a: number) => a >= at.sides && a < at.bits ? `side ${(a - at.sides) / 4}` : `${a}`;
  return low === 3 ? `atom ${names[x >>> 4]?.name}` : low === 7 ? `integer ${x >> 4}` : tag === 3 ? `functor ${names[x >>> 12]?.name}/${x >>> 4 & 255}` : `${['REF', 'STR', 'LIS'][tag]} ${where(x - tag)}`;
};
const small = { heapBytes: 1 << 20, envBytes: 1 << 16, choiceBytes: 1 << 16, sideBytes: 1 << 16, symbolBytes: 1 << 16, trace: 60 };
const GOALS = ['findall(X, catch((X = 1 ; X = 2 ; throw(a)), a, fail), L)', 'findall(X, catch((X = 1 ; X = 2 ; throw(a)), a, X = 3), L)', 'catch(findall(X, (X = 1 ; X = 2 ; throw(a)), _), a, true)'];
for (const goal of GOALS) {
  const c = prolog.open('', { compile: small }).compile(goal), e = engines.wasm(c.program, c.at.end);
  console.log(`?- ${goal}.`);
  console.log(answers(c, e).map(ts => ts.map(t => writeq(t)).join(', ')).join(' ; '));
  const m = e.memory(), at = c.at as unknown as Record<string, number>;
  // The words stay after the end of the area has moved. In the first goal nothing is written over the term that was thrown.
  for (let i = 0; i < 12; i++) { const x = m.getInt32(at.sides + 4 * i, true); console.log(`  side ${String(i).padStart(2)}  ${what(at, (c as any).symbols?.names ?? [], x)}`); }
  e.close();
}

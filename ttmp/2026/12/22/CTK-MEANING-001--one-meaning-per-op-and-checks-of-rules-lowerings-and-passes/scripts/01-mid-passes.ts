// 01-mid-passes.ts: Mid's passes on random functions. `compare` decides for every input whether a pass kept what the
// function computes. Wherever it says "equal", both functions also run on random inputs in Mid's interpreter.
// From the root: node --conditions=ctk-source ttmp/2026/12/22/CTK-MEANING-001*/scripts/01-mid-passes.ts [FUNCTIONS] [SEED]
import { gvnFunction, licmFunction, mid, simplifyFunction, srFunction, unswitchFunction, verifyMid } from '@go-go-golems/ctk-mid';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compare } from '@go-go-golems/ctk-meaning';
import { random, sample } from '../../../../../../packages/meaning/src/compare.ts';
import { randomMid } from '../../../../../../packages/meaning/test/programs.ts';

const FUNCTIONS = +(process.argv[2] ?? 1000), pick = random(+(process.argv[3] ?? 1)), INPUTS = 20;
const KINDS = { plain: {}, wide: { wide: true }, loops: { loops: true } };
const PASSES: Record<string, (mod: any) => void> = { standard: mod => void mid.standard.run(mod, {}) };
for (const [name, pass] of Object.entries({ simplify: simplifyFunction, gvn: gvnFunction, licm: licmFunction, unswitch: unswitchFunction, sr: srFunction }))
  PASSES[name] = mod => mod.apply(tk.pass(name).run((fn: any) => void pass(fn, {})));

/** what a run gives: its result, 'trap', or null when it takes too long to count */
const run = (mod: any, inputs: any[]): string | null => {
  try {
    return String(mod.run('f', inputs, { fuel: 20_000 }));
  } catch (error: any) {
    return /fuel/.test(error.message) ? null : 'trap';
  }
};

const total = { equal: 0, different: 0, unknown: 0, runs: 0, disagree: 0 }, table: Record<string, any> = {}, reasons: Record<string, number> = {};
for (const [kind, how] of Object.entries(KINDS))
  for (let n = 0; n < FUNCTIONS; n++) {
    const before = randomMid(pick, how);
    before.apply(verifyMid);
    for (const [name, pass] of Object.entries(PASSES)) {
      const after = before.clone();
      pass(after);
      const start = performance.now(), answer = compare(before.fn('f') as any, after.fn('f') as any, { ms: 3000, conflicts: 30_000 });
      const row = (table[`${kind} ${name}`] ??= { equal: 0, different: 0, unknown: 0, ms: 0 });
      row.ms += performance.now() - start;
      row[answer.verdict]++;
      total[answer.verdict]++;
      if (answer.verdict === 'different') console.log(`DIFFERENT: ${kind} ${n} ${name}\n${before.fn('f')}\n${after.fn('f')}`, answer);
      if (answer.verdict === 'unknown') reasons[answer.reason] = (reasons[answer.reason] ?? 0) + 1;
      if (answer.verdict !== 'equal') continue;
      for (let k = 0; k < INPUTS; k++) {
        const inputs = before.fn('f').params.map((p: any) => sample(p.type, pick)), [a, b] = [run(before, inputs), run(after, inputs)];
        if (a === null || b === null) continue;
        total.runs++;
        if (a !== b) total.disagree++, console.log(`DISAGREE: ${kind} ${n} ${name}`, inputs, a, b);
      }
    }
  }
for (const row of Object.values(table)) row.ms = +(row.ms / FUNCTIONS).toFixed(1);
console.table(table);
console.log('why open:', reasons);
console.log(JSON.stringify(total));

// Random programs with tables beside the textbook's machine of Chapter 16, for so many seconds. A difference ends the run and shows the program.
//   node --conditions=ctk-source --stack-size=4000 01-random.ts [SECONDS] [SEED]
import { besideTextbook, ways } from '../../../../../../apps/prolog/test/tables.ts';

const [seconds = '60', seed = '1000'] = process.argv.slice(2);
const sum = { programs: 0, questions: 0, refused: 0, differ: 0, rows: 0 }, end = performance.now() + 1000 * +seconds;
for (let s = +seed; performance.now() < end; s++) {
  // each program as it is, on the interpreter of mid, which starts at once; and one group in four also optimized, as machine code, and with a collection at every call
  const r = besideTextbook(s, 20, s % 4 ? ways.slice(1, 2) : ways);
  sum.programs += 20;
  for (const k of ['questions', 'refused', 'differ', 'rows'] as const) sum[k] += r[k];
}
console.log(`seeds from ${seed}: ${sum.programs} programs, ${sum.questions} questions, ${sum.rows} rows, all right; ${sum.refused} questions were refused, ${sum.differ} of them by only one of the two`);

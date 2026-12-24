// report.ts — what a check found: one result per rule, op, case or function, and all of them as text.

import type { Comparison } from './compare.ts';

export interface Result {
  /** the rule, op, lowering case or function */
  name: string;
  verdict: Comparison['verdict'];
  /** how many programs were compared for it; for an op, how many inputs */
  cases: number;
  /** how many of the cases are different */
  different: number;
  /** a case that shows the difference, as text */
  example?: Example;
  /** why the answer is not known, or what is wrong without an input to show for it */
  reason?: string;
}
export interface Example {
  /** the program as it was, and what it became; for an op, twice the op */
  before: string;
  after: string;
  /** the parameters with their values: 'x = 0, y = 1' */
  input: string;
  /** what each of the two gives for that input */
  gives: [string, string];
  /** for an op, whose two results come from two ways to run it: which ways */
  by?: [string, string];
}

export class Report {
  declare readonly name: string;
  declare readonly results: Result[];
  constructor(name: string, results: Result[]) {
    this.name = name;
    this.results = results;
  }
  /** everything was shown to be equal */
  get ok(): boolean {
    return this.results.every(r => r.verdict === 'equal');
  }
  /** what is different */
  get wrong(): Result[] {
    return this.results.filter(r => r.verdict === 'different');
  }
  /** what could not be settled */
  get open(): Result[] {
    return this.results.filter(r => r.verdict === 'unknown');
  }
  toString(): string {
    const { results } = this, count = (n: number, what: string) => (n ? [`${n} ${what}`] : []);
    const right = results.length - this.wrong.length - this.open.length;
    const counts = [...count(right, 'right'), ...count(this.wrong.length, 'WRONG'), ...count(this.open.length, 'open')];
    const head = `${this.name}: ${counts.join(', ') || 'nothing to check'}`;
    const lines = [...this.wrong, ...this.open].flatMap(r => {
      const { name, reason, cases, different, example } = r, verdict = r.verdict === 'different' ? 'WRONG' : 'open';
      const count = `${different} of ${cases}`, often = !different || cases < 2 ? '' : example?.by ? ` for ${count} inputs` : ` in ${count} cases`;
      const first = `  ${name}: ${verdict}${often}${reason ? `, ${reason}` : ''}`;
      if (!example) return [first];
      const { before, after, input, gives, by } = example, on = input ? `for ${input}: ` : '';
      if (by) return [first, `    ${before} ${on}${gives[0]} by ${by[0]}, ${gives[1]} by ${by[1]}`];
      return [first, program('before', before), program('after', after), `    ${on}${gives[0]} before, ${gives[1]} after`];
    });
    return [head, ...lines].join('\n');
  }
}

/** a program under its label; one of several lines starts on a line of its own */
const program = (label: string, text: string): string =>
  text.includes('\n') ? `    ${label}\n${text.replace(/^/gm, '      ')}` : `    ${label.padEnd(6)}  ${text}`;

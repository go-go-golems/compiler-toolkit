import { Documented } from '@go-go-golems/compiler-toolkit';
import type { Path } from './matrix.ts';

export interface Choice {
  readonly column: number;
  readonly path: Path;
  /** Number of branches beginning with an unconditional action. */
  readonly immediate: number;
}

export class Strategy extends Documented {
  readonly name: string;
  readonly choose: (choices: readonly Choice[]) => Choice;

  constructor(name: string, choose: Strategy['choose']) {
    super();
    this.name = name;
    this.choose = choose;
  }
}

export const strategies = {
  leftmost: new Strategy('leftmost', choices => choices[0])
    .doc({ summary: 'Test the first eligible occurrence in source order.' }),
  discriminating: new Strategy('discriminating', choices =>
    choices.reduce((a, b) => b.immediate > a.immediate ? b : a))
    .doc({ summary: 'Prefer the most immediately decisive branches, breaking ties by source order.' }),
};

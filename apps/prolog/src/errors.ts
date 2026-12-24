import type { Position, Term } from './cells.ts';

/** A program or a goal that cannot be compiled: a mistake in its text, or something outside the subset. */
export class SourceError extends Error {
  readonly at?: Position;
  constructor(message: string, at?: Position) {
    super(at ? `line ${at.line}, column ${at.column}: ${message}` : message);
    this.name = 'SourceError';
    this.at = at;
  }
}

/** An error that nothing in the program has caught. The run is over. `found` are the answers in front of it. */
export class Uncaught extends Error {
  readonly term: Term;
  readonly found: Term[][] = [];
  constructor(term: Term) {
    super('an error that the program does not catch');
    this.name = 'Uncaught';
    this.term = term;
  }
}

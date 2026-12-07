// revisions.ts — whether a compile's result still describes its inputs (PR #21 review). Every change to the inputs (an
// edit, a deleted file, saved settings) counts up; a compile records the count it started from, and its result is
// current only while nothing has changed since. A boolean `stale` that the compile's end cleared lost an edit made while
// a compile was running, and Run then executed the old binary.

export class Revisions {
  /** the inputs' revision: one more per change */
  declare now: number;
  /** the revision the current result was compiled from */
  declare built: number;
  constructor() {
    this.now = 0;
    this.built = 0;
  }
  /** the inputs changed */
  edit(): void {
    this.now++;
  }
  /** a compile starts from the inputs as they are: the revision to give `done` */
  start(): number {
    return this.now;
  }
  /** a compile that started at `rev` finished: its result is current unless the inputs changed meanwhile */
  done(rev: number): void {
    this.built = rev;
  }
  /** a newly opened project: nothing compiled, nothing changed */
  reset(): void {
    this.now = 0;
    this.built = 0;
  }
  /** the inputs changed since the result was compiled */
  get stale(): boolean {
    return this.now !== this.built;
  }
}

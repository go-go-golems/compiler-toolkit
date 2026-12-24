import type { Value } from './parser.ts';
import { tupleKey } from './relation.ts';

/** Constants as 32-bit words. Equal values have equal words. Nothing else may be assumed about a word. */
export class Constants {
  readonly #words = new Map<string, number>();
  readonly #values: Value[] = [];

  constructor(values: Iterable<Value> = []) { for (const v of values) this.word(v); }
  word(value: Value): number {
    const key = tupleKey([value]);
    let word = this.#words.get(key);
    if (word === undefined) {
      this.#words.set(key, word = this.#values.length);
      this.#values.push(value);
    }
    return word;
  }
  value(word: number): Value { return this.#values[word]; }
  /** All values. A table made from them gives out the same words. */
  values(): readonly Value[] { return Object.freeze([...this.#values]); }
}

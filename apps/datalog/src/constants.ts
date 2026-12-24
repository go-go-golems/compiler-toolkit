import type { Value } from './parser.ts';
import { tupleKey } from './relation.ts';

/** The integers that linear memory can compute with: a word has 32 bits, and one of them says that it is an integer. */
export const LEAST = -(2n ** 30n), MOST = 2n ** 30n - 1n;
export const fits = (n: bigint) => n >= LEAST && n <= MOST;
export const tooLarge = (relation: string, what: string | bigint) =>
  Error(`${relation}: ${what} is too large for linear memory, which computes with integers from ${LEAST} to ${MOST}`);

/**
 * Constants as 32-bit words. Equal values have equal words. The word of an integer n that fits is 2n + 1, so odd words
 * compare as their integers do. Every other value gets an even word, in the order in which they come.
 */
export class Constants {
  readonly #words = new Map<string, number>();
  readonly #values: Value[] = [];

  constructor(values: Iterable<Value> = []) { for (const v of values) this.word(v); }
  word(value: Value): number {
    if (typeof value === 'bigint' && fits(value)) return Number(value) * 2 + 1;
    const key = tupleKey([value]);
    let word = this.#words.get(key);
    if (word === undefined) {
      this.#words.set(key, word = 2 * this.#values.length);
      this.#values.push(value);
    }
    return word;
  }
  value(word: number): Value { return word & 1 ? BigInt(word >> 1) : this.#values[word / 2]; }
  /** The values with a place in the table. A table made from them gives out the same words. */
  values(): readonly Value[] { return Object.freeze([...this.#values]); }
}

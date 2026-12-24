// Garbage collection.

/** What a table slot needs that a choice point or an environment can hold. */
export interface Slot {
  /** arguments in a choice point */
  arity: number;
  /** words with cells that the code behind the slot can read: distances below B, or below E */
  live: number[];
}
/**
 * The slots as they stand in memory: for each one the address of a record with the bytes of its arguments, its live words,
 * and 0. Equal records are stored once.
 */
export function slotTable(slots: ReadonlyMap<number, Slot>, count: number, base: number): Uint8Array {
  const words: number[] = Array(count).fill(0), known = new Map<string, number>();
  for (const [slot, { arity, live }] of slots) {
    const list = [4 * arity, ...live, 0], key = list.join();
    if (!known.has(key)) { known.set(key, base + 4 * words.length); words.push(...list); }
    words[slot] = known.get(key)!;
  }
  return new Uint8Array(new Int32Array(words).buffer);
}

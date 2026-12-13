// All offsets in memory are bytes. A header contains the payload length in words.
// Even header kinds leave bit zero available for the copying collector's forwarding pointer.
export const CONS = 2, TUPLE = 4, POS = 6, NEG = 8, CLOSURE = 10;
export const SHIFT = 4, MASK = (1 << SHIFT) - 1;
export const EMPTY = 3, WORD = 4, PAGE = 65536;
export const BITS = 30, BASE = 2 ** BITS, MIN = -BASE / 2, MAX = BASE / 2 - 1;
export const header = (kind: number, length: number) => length << SHIFT | kind;
export const failures = ['ArithmeticError', 'FunctionClauseError', 'CaseClauseError', 'MatchError', 'BadFunctionError', 'BadArityError'];

export function failure(category: string) {
  const index = failures.indexOf(category);
  if (index < 0) throw Error('unknown Elixir failure ' + category);
  return ((index + 1) << 2) | EMPTY;
}

export class Atoms {
  readonly names = ['nil', 'false', 'true'];
  private readonly ids = new Map(this.names.map((name, n) => [name, n]));
  intern(name: string): number {
    let id = this.ids.get(name);
    if (id === undefined) {
      id = this.names.push(name) - 1;
      this.ids.set(name, id);
    }
    return (id << 2) | 2;
  }
}

export function digits(value: bigint): number[] {
  const limbs: number[] = [];
  for (let x = value < 0n ? -value : value; x; x >>= BigInt(BITS))
    limbs.push(Number(x & BigInt(BASE - 1)));
  return limbs;
}

// Globals are private to one module instance. A root slot is eight bytes in keepGcRoots.
export const G = { sp: 0, limit: 1, base: 2, top: 3, moves: 4, peak: 5, allocations: 6, collections: 7, livePeak: 8 };
export const initial = [0, PAGE, PAGE, PAGE, 0, 0, 0, 0, 0];
export const rootStack = { sp: G.sp, limit: G.limit };

import { cons, tuple } from '../terms.ts';
import type { Term } from '../terms.ts';
import type { Lowered } from './lower.ts';
import { Atoms, BASE, CONS, EMPTY, G, MASK, MAX, MIN, NEG, PAGE, POS, SHIFT, TUPLE, WORD, digits, failures, header } from './layout.ts';

type Invoke = (name: string, ...args: number[]) => number;
export type Statistics = Record<keyof typeof G, number>;

// One instance owns one mutable heap. Runs are sequential and start empty.
// Function terms stay inside the compiled module. The host exchanges ordinary
// Elixir data, retaining object identity when it decodes a shared tail.
export function session(compiled: Lowered, invoke: Invoke) {
  const { exported } = compiled;
  // Runtime input atoms extend this session's table after the literal IDs.
  const atoms = new Atoms();
  for (const name of compiled.atoms.names) atoms.intern(name);

  function run(name: string, ...args: Term[]): Term {
    const id = name + '/' + args.length;
    if (!exported.has(id)) throw Error('undefined function ' + id);
    const words: number[] = [];
    const pointers = new Map<Term, number>();
    function pack(x: Term): number {
      if (x === null) return EMPTY;
      if (typeof x === 'string') return atoms.intern(x);
      if (typeof x === 'bigint' && x >= MIN && x <= MAX) return Number(x) << 2;
      const known = pointers.get(x);
      if (known !== undefined) return known;
      const ref = PAGE + words.length * WORD + 1;
      pointers.set(x, ref);
      if (typeof x === 'bigint') {
        const ds = digits(x);
        words.push(header(x < 0n ? NEG : POS, ds.length));
        for (const d of ds) words.push(d);
      } else if ('captures' in x) throw Error('a function has no portable term encoding');
      else if ('items' in x) {
        words.push(header(TUPLE, x.items.length));
        const at = words.length;
        words.length += x.items.length;
        x.items.forEach((item, i) => { words[at + i] = pack(item); });
      } else {
        let cell = x;
        for (;;) {
          const at = words.length;
          words.push(header(CONS, 2), 0, 0);
          words[at + 1] = pack(cell.head);
          const tail = cell.tail;
          if (!tail || typeof tail !== 'object' || !('head' in tail) || pointers.has(tail)) {
            words[at + 2] = pack(tail);
            break;
          }
          const next = PAGE + words.length * WORD + 1;
          words[at + 2] = next;
          pointers.set(tail, next);
          cell = tail;
        }
      }
      return ref;
    }
    const packed = args.map(pack);
    invoke('$reset');
    for (const word of words) invoke('$push', word);
    const value = invoke(id, ...packed);
    if ((value & 3) === EMPTY && value !== EMPTY) {
      const category = failures[(value >>> 2) - 1];
      const e = Error(category + ' in ' + id);
      e.name = category;
      throw e;
    }
    const seen = new Map<number, Term>();
    function unpack(word: number): Term {
      if (word === EMPTY) return null;
      if ((word & 3) === 0) return BigInt(word >> 2);
      if ((word & 3) === 2) return atoms.names[word >>> 2];
      if (seen.has(word)) return seen.get(word)!;
      const addr = word - 1;
      const h = invoke('$read', addr), kind = h & MASK, len = h >>> SHIFT;
      const read = (i: number) => invoke('$read', addr + WORD * (1 + i));
      let result: Term;
      if (kind === POS || kind === NEG) {
        let n = 0n;
        for (let i = len - 1; i >= 0; i--) n = n * BigInt(BASE) + BigInt(read(i));
        result = kind === NEG ? -n : n;
      } else if (kind === CONS) {
        // Walk the spine before rebuilding immutable cells. An element can
        // share a suffix with this very list, so consult the cache at each step.
        const cells: [number, Term][] = [];
        let tail = word;
        while ((tail & 3) === 1 && !seen.has(tail) && (invoke('$read', tail - 1) & MASK) === CONS) {
          cells.push([tail, unpack(invoke('$read', tail - 1 + WORD))]);
          tail = invoke('$read', tail - 1 + 2 * WORD);
        }
        result = unpack(tail);
        for (let i = cells.length - 1; i >= 0; i--) {
          result = cons(cells[i][1], result);
          seen.set(cells[i][0], result);
        }
      } else if (kind === TUPLE) {
        const fields: Term[] = [];
        for (let i = 0; i < len; i++) fields.push(unpack(read(i)));
        result = tuple(...fields);
      } else throw Error('a function has no portable term encoding');
      seen.set(word, result);
      return result;
    }
    return unpack(value);
  }

  function statistics(): Statistics {
    const result = {} as Statistics;
    for (const key of Object.keys(G) as (keyof typeof G)[]) result[key] = invoke('$' + key);
    return result;
  }
  return { run, statistics };
}

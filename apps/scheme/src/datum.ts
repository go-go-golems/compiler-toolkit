import { ATOMIC, INDEXED } from './heap.ts';
import { character, type Objects } from './objects.ts';
import { parseNumber } from './numeric-syntax.ts';
import { isDot, type Datum } from './reader.ts';
import { TRUE, FALSE, EMPTY, VECTOR, BYTES, WORD, characterNames } from './values.ts';

// Register compound values before visiting children. References can then
// denote the container under construction without recursively copying it.
export function datum(o: Objects, root: Datum): bigint {
  const labels = new Map<string, bigint>();
  function visit(d: Datum): bigint {
    const remember = (word: bigint) => {
      for (const label of d.labels ?? []) {
        if (labels.has(label)) throw Error('duplicate datum label');
        labels.set(label, word);
      }
      return word;
    };
    if ('text' in d) {
      if (d.ref) {
        const value = labels.get(d.ref);
        if (value === undefined) throw Error('undefined datum label');
        return remember(value);
      }
      const s = d.text;
      if (d.escaped) return remember(o.spelling(s, true));
      if (s.startsWith('"')) return remember(o.spelling(JSON.parse(s)));
      if (s.startsWith('#\\')) {
        const name = s.slice(2);
        const cp = [...name].length === 1 ? name.codePointAt(0) :
          /^x[0-9a-f]+$/i.test(name) ? parseInt(name.slice(1), 16) : characterNames.get(name);
        if (cp === undefined) throw Error('unknown character');
        return remember(character(cp));
      }
      if (/^#(?:true|t|false|f)$/i.test(s)) return remember(/^#t/i.test(s) ? TRUE : FALSE);
      const n = parseNumber(s);
      if (n !== undefined) return remember(o.number(n));
      if (s.startsWith('#') || isDot(d)) throw Error('invalid datum');
      return remember(o.spelling(s, true));
    }
    if (d.vector) {
      const bytes = d.vector === 'bytevector', n = d.items.length;
      const at = o.allocate(WORD + n * (bytes ? 1 : WORD), bytes ? ATOMIC : INDEXED);
      const ref = remember((bytes ? BYTES : VECTOR) | BigInt(at) | TRUE);
      o.view.setUint32(at, n, true);
      d.items.forEach((item, i) => {
        const value = visit(item);
        if (bytes) {
          if ((value & 3n) || value < 0n || value > (255n << 2n)) throw Error('invalid byte');
          o.view.setUint8(at + WORD + i, Number(value >> 2n));
        } else o.view.setBigInt64(at + WORD * (i + 1), value, true);
      });
      return ref;
    }
    if (!d.items.length) return remember(EMPTY);
    const first = remember(o.pair(FALSE, EMPTY));
    let tail = first;
    for (let i = 0; i < d.items.length; i++) {
      if (isDot(d.items[i])) {
        o.set(tail, 1, visit(d.items[i + 1]));
        break;
      }
      if (i) {
        const next = o.pair(FALSE, EMPTY);
        o.set(tail, 1, next);
        tail = next;
      }
      o.set(tail, 0, visit(d.items[i]));
    }
    return first;
  }
  return visit(root);
}

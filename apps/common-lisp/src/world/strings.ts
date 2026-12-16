import { arrayDimension, checkElement, isStringElement, makeArray, rowMajorRef, rowMajorSet } from './arrays.ts';
import { fault, typeFault } from './faults.ts';
import { isString, stringLength } from './array-text.ts';
import { comparison } from '../text-forms.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import { standardNames } from './names.ts';
import type { Registration } from './primitives.ts';
import { integerValue } from './bounds.ts';
import { list } from './list.ts';
import { range, sequence } from './sequences.ts';
import { characterName, graphic, namedCharacter } from './characters.ts';
import type { World } from './world.ts';

// The closed compiler and live world both use Unicode scalar indices and
// ASCII casing. In particular, casing never changes string length.
const upper = (c: string) => 'A' <= c && c <= 'Z';
const lower = (c: string) => 'a' <= c && c <= 'z';
const alpha = (c: string) => upper(c) || lower(c);
const alnum = (c: string) => alpha(c) || ('0' <= c && c <= '9');
export const upcase = (c: string) => lower(c) ? c.toUpperCase() : c;
const downcase = (c: string) => upper(c) ? c.toLowerCase() : c;
const digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export function digitWeight(c: string, base: number) {
  const weight = digits.indexOf(upcase(c));
  return weight < base ? weight : -1;
}

const comparisons = standardNames.flatMap(name => comparison(name) ?? []);
type Relation = typeof comparisons[number]['relation'];
function holds(relation: Relation, order: number) {
  switch (relation) {
    case 'eq': return order === 0;
    case 'ne': return order !== 0;
    case 'lt_u': return order < 0;
    case 'le_u': return order <= 0;
    case 'gt_u': return order > 0;
    case 'ge_u': return order >= 0;
  }
}

/** Register the text procedures beside the list and sequence operations.
 * The caller roots all arguments across allocations until results are live. */
export function installStrings(world: World, { one, test, text }: Registration): void {
  const { heap: h, nil } = world;
  const char = (x: Word) => {
    checkElement(world, 'CHARACTER', x);
    return h.characterValue(x);
  };
  const string = (x: Word) => isString(h, x);
  const key = (name: string) => world.keyword(name);
  const point = (c: string, fold = false) => (fold ? upcase(c) : c).codePointAt(0)!;
  const radix = (x?: Word) => {
    if (x === undefined) return 10;
    const base = Number(integerValue(world, x));
    if (base < 2 || base > digits.length)
      typeFault(world, x, list(h, [world.cl('INTEGER'), h.integer(2n), h.integer(BigInt(digits.length))]),
        'expected a radix from 2 through 36');
    return base;
  };

  test('CHARACTERP', 1, ([x]) => h.kind(x) === 'character');
  one('CHARACTER', 1, ([x]) => {
    if (h.kind(x) === 'character') return x;
    const input = view(x);
    if (input.length !== 1) typeFault(world, x, 'CHARACTER', 'expected one character');
    return h.character(input.get(0));
  });
  one('STRING', 1, ([x]) => string(x) ? x : h.string(text(x)));
  for (const op of ['CHAR-CODE', 'CHAR-INT']) one(op, 1, ([x]) => h.integer(BigInt(point(char(x)))));
  one('CODE-CHAR', 1, ([x]) => {
    const cp = integerValue(world, x);
    return cp < 0n || cp > 0x10ffffn || (cp >= 0xd800n && cp <= 0xdfffn)
      ? nil : h.character(String.fromCodePoint(Number(cp)));
  });
  one('CHAR-NAME', 1, ([x]) => {
    const name = characterName(char(x));
    return name === undefined ? nil : h.string(name);
  });
  one('NAME-CHAR', 1, ([x]) => {
    const c = namedCharacter(text(x));
    return c === undefined ? nil : h.character(c);
  });
  one('CHAR-UPCASE', 1, ([x]) => h.character(upcase(char(x))));
  one('CHAR-DOWNCASE', 1, ([x]) => h.character(downcase(char(x))));
  test('UPPER-CASE-P', 1, ([x]) => upper(char(x)));
  test('LOWER-CASE-P', 1, ([x]) => lower(char(x)));
  test('BOTH-CASE-P', 1, ([x]) => alpha(char(x)));
  test('ALPHA-CHAR-P', 1, ([x]) => alpha(char(x)));
  test('ALPHANUMERICP', 1, ([x]) => alnum(char(x)));
  test('GRAPHIC-CHAR-P', 1, ([x]) => graphic(char(x)));
  test('STANDARD-CHAR-P', 1, ([x]) => char(x) === '\n' || (' ' <= char(x) && char(x) <= '~'));
  one('DIGIT-CHAR', [1, 2], ([x, base]) => {
    const n = Number(integerValue(world, x));
    const limit = radix(base);
    return n >= 0 && n < limit ? h.character(digits[n]) : nil;
  });
  one('DIGIT-CHAR-P', [1, 2], ([x, base]) => {
    const n = digitWeight(char(x), radix(base));
    return n >= 0 ? h.integer(BigInt(n)) : nil;
  });

  const initial = key('INITIAL-ELEMENT'), elementType = key('ELEMENT-TYPE');
  one('MAKE-STRING', [1], args => {
    const options = parseKeywords(world, args, 1, [initial, elementType]);
    const kind = world.types.arrayElement(options.get(elementType) ?? world.cl('CHARACTER'));
    if (!isStringElement(kind)) fault('expected a string element type');
    if (kind === 'NIL') return makeArray(world, [arrayDimension(world, args[0])], kind, {
      initialElement: options.get(initial),
    });
    const c = options.get(initial) ?? h.character('\0');
    checkElement(world, 'CHARACTER', c);
    return h.makeString(arrayDimension(world, args[0]), c);
  });

  // Existing strings support direct scalar indexing. Convert only symbol and
  // character designators to host arrays, never a second temporary Lisp string.
  function view(x: Word) {
    const length = stringLength(h, x);
    if (length !== undefined) return { length, get: (i: number) => char(rowMajorRef(h, x, i)) };
    const values = [...text(x)];
    return { length: values.length, get: (i: number) => values[i] };
  }
  for (const op of ['STRING-TRIM', 'STRING-LEFT-TRIM', 'STRING-RIGHT-TRIM']) {
    one(op, 2, ([bag, x]) => {
      const chars = sequence(world, bag), members = new Set<string>();
      for (let i = 0; i < chars.length; i++) {
        const item = chars.read(i);
        if (h.kind(item) !== 'character') typeFault(world, item, 'CHARACTER', 'expected a character in the trim bag');
        members.add(char(item));
      }
      const input = view(x);
      let a = 0, b = input.length;
      if (op !== 'STRING-RIGHT-TRIM') while (a < b && members.has(input.get(a))) a++;
      if (op !== 'STRING-LEFT-TRIM') while (a < b && members.has(input.get(b - 1))) b--;
      if (a === 0 && b === input.length && string(x)) return x;
      const result = h.makeString(b - a, h.character('\0'));
      for (let i = a; i < b; i++) rowMajorSet(h, result, i - a, h.character(input.get(i)));
      return result;
    });
  }
  const start = key('START'), end = key('END');
  for (const prefix of ['', 'N']) for (const action of ['UPCASE', 'DOWNCASE', 'CAPITALIZE']) {
    one(prefix + 'STRING-' + action, [1], args => {
      const x = args[0];
      if (prefix && !string(x)) typeFault(world, x, 'STRING', 'expected a string');
      const input = view(x);
      const options = parseKeywords(world, args, 1, [start, end]);
      const { start: a, end: b } = range(world, input, options.get(start), options.get(end));
      const result = prefix ? x : h.makeString(input.length, h.character('\0'));
      let inWord = false;
      for (let i = prefix ? a : 0; i < (prefix ? b : input.length); i++) {
        let c = input.get(i);
        if (a <= i && i < b) {
          const capitalize = action === 'CAPITALIZE' && !inWord;
          inWord = alnum(c);
          c = action === 'UPCASE' || capitalize ? upcase(c) : downcase(c);
        }
        rowMajorSet(h, result, i, h.character(c));
      }
      return result;
    });
  }

  const bounds = ['START1', 'END1', 'START2', 'END2'].map(key);
  for (const { op, relation, fold } of comparisons) {
    if (op.startsWith('CHAR')) {
      test(op, [1], args => {
        const points = args.map(x => point(char(x), fold));
        // Inequality requires every pair to differ, including non-neighbors.
        if (relation === 'ne') return new Set(points).size === points.length;
        return points.every((x, i) => i === 0 || holds(relation, points[i - 1] - x));
      });
      continue;
    }
    one(op, [2], args => {
      const x = view(args[0]), y = view(args[1]);
      const options = parseKeywords(world, args, 2, bounds);
      const { start: a, end: b } = range(world, x, options.get(bounds[0]), options.get(bounds[1]));
      const { start: c, end: d } = range(world, y, options.get(bounds[2]), options.get(bounds[3]));
      let i = a, j = c, order = 0;
      while (i < b && j < d) {
        order = point(x.get(i), fold) - point(y.get(j), fold);
        if (order !== 0) break;
        i++;
        j++;
      }
      if (order === 0) order = (b - i) - (d - j);
      if (!holds(relation, order)) return nil;
      return relation === 'eq' ? world.t : h.integer(BigInt(i));
    });
  }
}

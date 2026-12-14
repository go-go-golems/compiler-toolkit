import type { Objects } from './objects.ts';
import { parseNumber } from './numeric-syntax.ts';
import { CHARACTER, EMPTY, FALSE, PAIR, REAL, STRING, SYMBOL, TRUE, VECTOR, decode, realText, show } from './values.ts';

function symbolName(s: string) {
  if (s !== '.' && /^[a-z!$%&*+./:<=>?@^_~-][a-z0-9!$%&*+./:<=>?@^_~-]*$/i.test(s)
      && !/^[+-](?:inf|nan)\.0/i.test(s) && parseNumber(s) === undefined) return s;
  return '|' + s.replace(/[\\|]/g, c => '\\' + c) + '|';
}

export function write(o: Objects, root: bigint, mode: string) {
  const shared = mode === 'write-shared', display = mode === 'display';
  const seen = new Set<bigint>(), active = new Set<bigint>(), repeat = new Set<bigint>();
  const labels = new Map<bigint, number>();
  const pair = (x: bigint) => (x & 7n) === PAIR;
  const vector = (x: bigint) => (x & ~0xfffffff8n) === (VECTOR | TRUE);
  const length = (x: bigint) => o.view.getUint32(Number(x & 0xfffffff8n), true);
  function scan(x: bigint) {
    if (!pair(x) && !vector(x)) return;
    if (seen.has(x)) {
      if (shared || active.has(x)) repeat.add(x);
      return;
    }
    seen.add(x);
    active.add(x);
    if (pair(x)) { scan(o.field(x)); scan(o.field(x, 1)); }
    else for (let i = 1; i <= length(x); i++) scan(o.field(x, i));
    active.delete(x);
  }
  scan(root);
  function render(x: bigint): string {
    let prefix = '';
    if (repeat.has(x)) {
      const id = labels.get(x);
      if (id !== undefined) return '#' + id + '#';
      prefix = '#' + labels.size + '=';
      labels.set(x, labels.size);
    }
    if (pair(x)) {
      const parts: string[] = [];
      do {
        parts.push(render(o.field(x)));
        x = o.field(x, 1);
      } while (pair(x) && !repeat.has(x));
      if (x !== EMPTY) parts.push('.', render(x));
      return prefix + '(' + parts.join(' ') + ')';
    }
    if (vector(x)) return prefix + '#(' +
      Array.from({ length: length(x) }, (_, i) => render(o.field(x, i + 1))).join(' ') + ')';
    if ((x & 7n) === REAL) return realText(o.view.getFloat64(Number(x - REAL), true));
    if (display && (x & 7n) === STRING) return o.text(x);
    if (display && (x & ~0xfffffff8n) === (CHARACTER | TRUE))
      return String.fromCodePoint(Number((x & 0xffffffffn) >> 3n));
    const text = show(decode(x, o.view));
    if (!display && (x & 7n) === SYMBOL && x !== FALSE && x !== EMPTY) return symbolName(text);
    return text;
  }
  return render(root);
}

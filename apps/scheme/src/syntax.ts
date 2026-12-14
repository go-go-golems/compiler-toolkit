import { fail, identifier, list } from './reader.ts';
import type { Atom, Datum } from './reader.ts';

// Each ellipsis adds one array dimension. The axes are independent, so a
// repeated pattern may contain a different number of matches in each row.
type Capture = Datum | Capture[];
type Captures = Map<string, Capture>;

function token(d: Datum | undefined, text: string): boolean {
  return !!d && 'text' in d && d.text === text;
}

export function rules(spec: Datum[]) {
  const custom = spec[1] && 'text' in spec[1] ? spec[1] : undefined;
  const start = custom ? 2 : 1;
  if (spec.length < start + 2) fail(spec[0].at, 'expected literals and a syntax rule');
  const literals = list(spec[start]).map(identifier);
  const literal = (a: Atom) => literals.some(l => l.key === a.key);
  const ellipsis = (d: Datum | undefined) => !!d && 'text' in d &&
    d.text === (custom?.text ?? '...') && !literal(d);
  const variable = (a: Atom) => !literal(a) && a.text !== '_' && a.text !== '.' &&
    !ellipsis(a) && !/^(?:["#]|[+-]?\d)/.test(a.text);

  function keys(d: Datum, result = new Set<string>()): Set<string> {
    if ('items' in d) for (const item of d.items) keys(item, result);
    else if (variable(d)) result.add(d.key);
    return result;
  }

  function match(pattern: Datum, input: Datum, vars: Captures, same: (a: Atom, b: Atom) => boolean): boolean {
    if ('text' in pattern) {
      if (literal(pattern)) return 'text' in input && same(pattern, input);
      if (pattern.text === '_') return true;
      if (!variable(pattern)) return token(input, pattern.text);
      if (vars.has(pattern.key)) fail(pattern.at, 'duplicate pattern variable ' + pattern.text);
      vars.set(pattern.key, input);
      return true;
    }
    if (!('items' in input) || pattern.vector !== input.vector) return false;
    const ps = pattern.items, vs = input.items;
    const dot = ps.findIndex(d => token(d, '.')), end = dot < 0 ? ps.length : dot;
    const tail = vs.findIndex(d => token(d, '.')), count = tail < 0 ? vs.length : tail;
    let j = 0;
    for (let i = 0; i < end; i++) {
      const p = ps[i];
      if (!ellipsis(ps[i + 1])) {
        if (j >= count || !match(p, vs[j++], vars, same)) return false;
        continue;
      }
      // Reserve the fixed suffix of this list before consuming the repetition.
      const stop = count - (end - i - 2);
      if (stop < j) return false;
      const names = keys(p);
      for (const name of names) vars.set(name, []);
      for (; j < stop; j++) {
        const row: Captures = new Map();
        if (!match(p, vs[j], row, same)) return false;
        for (const name of names) (vars.get(name) as Capture[]).push(row.get(name)!);
      }
      i++;
    }
    if (dot < 0) return j === vs.length;
    if (dot + 2 !== ps.length) fail(pattern.at, 'expected dotted pattern tail');
    const rest = j === tail ? vs[j + 1] : { at: input.at, items: vs.slice(j) };
    return match(ps[dot + 1], rest, vars, same);
  }

  function emit(d: Datum, vars: Captures, fresh: (a: Atom) => Atom, at: string, escaped = false): Datum {
    if ('text' in d) {
      const value = vars.get(d.key);
      if (Array.isArray(value)) fail(at, 'missing ellipsis after ' + d.text);
      return value ?? fresh(d);
    }
    if (!escaped && d.items.length === 2 && ellipsis(d.items[0]))
      return emit(d.items[1], vars, fresh, at, true);
    const items: Datum[] = [];
    function repeat(item: Datum, row: Captures, depth: number) {
      if (!depth) {
        items.push(emit(item, row, fresh, at, escaped));
        return;
      }
      const repeated = [...keys(item)].filter(k => Array.isArray(row.get(k)));
      if (!repeated.length) fail(at, 'ellipsis needs a repeated pattern variable');
      const size = (row.get(repeated[0]) as Capture[]).length;
      for (const name of repeated)
        if ((row.get(name) as Capture[]).length !== size) fail(at, 'inconsistent repetition lengths');
      for (let n = 0; n < size; n++) {
        const next = new Map(row);
        for (const name of repeated) next.set(name, (row.get(name) as Capture[])[n]);
        repeat(item, next, depth - 1);
      }
    }
    for (let i = 0; i < d.items.length; i++) {
      const item = d.items[i];
      if (token(item, '.') && i === d.items.length - 2) {
        const tail = emit(d.items[i + 1], vars, fresh, at, escaped);
        if (!items.length) return tail;
        if ('items' in tail && !tail.vector) items.push(...tail.items);
        else items.push(item, tail);
        break;
      }
      let depth = 0;
      while (!escaped && ellipsis(d.items[i + 1])) { i++; depth++; }
      repeat(item, vars, depth);
    }
    return { ...d, items, at };
  }

  const clauses = spec.slice(start + 1).map(d => {
    const rule = list(d);
    if (rule.length !== 2) fail(d.at, 'expected a pattern and template');
    const pattern = list(rule[0]);
    if (!pattern.length) fail(d.at, 'expected a macro pattern');
    return { pattern: { at: d.at, items: pattern.slice(1) }, template: rule[1] };
  });
  return (args: Datum[], at: string, same: (a: Atom, b: Atom) => boolean, fresh: (a: Atom) => Atom) => {
    for (const { pattern, template } of clauses) {
      const vars: Captures = new Map();
      if (match(pattern, { items: args, at }, vars, same)) return emit(template, vars, fresh, at);
    }
    return fail(at, 'no matching syntax rule');
  };
}

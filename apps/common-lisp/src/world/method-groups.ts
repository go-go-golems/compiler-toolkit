import { text } from './array-text.ts';
import { equal } from './equality.ts';
import { splitBody } from './environment.ts';
import { fault } from './faults.ts';
import { sameSpecializers, type Method } from './generic-dispatch.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import { spine } from './list.ts';
import type { Machine } from './machine.ts';
import { argumentShape } from './method-effective.ts';
import type { Syntax } from './syntax.ts';

export function defineCombination(s: Syntax, [name, ...args]: Word[]) {
  const w = s.world, { heap: h, nil } = w;
  const key = (k: string) => w.keyword(k);
  if (name === undefined || h.kind(name) !== 'symbol') fault('expected a method combination name');
  if (!args.length || (args[0] !== nil && h.kind(args[0]) !== 'pair')) {
    const options = parseKeywords(w, args, 0, ['DOCUMENTATION', 'OPERATOR', 'IDENTITY-WITH-ONE-ARGUMENT'].map(key));
    const op = options.get(key('OPERATOR')) ?? name;
    if (h.kind(op) !== 'symbol') fault('expected a method combination operator');
    return s.internal('DEFINE-COMBINATION', s.quote(name), options.get(key('DOCUMENTATION')) ?? nil,
      nil, s.quote(op), s.quote(options.get(key('IDENTITY-WITH-ONE-ARGUMENT')) ?? nil));
  }

  const [lambda, specs, ...forms] = args;
  if (specs === undefined) fault('missing method group specifiers');
  const actual = s.fresh('APPLICABLE'), names: Word[] = [], groups: Word[] = [];
  for (const group of s.items(specs)) {
    const [variable, ...parts] = s.items(group);
    if (!parts.length) fault('expected a qualifier pattern or predicate');
    names.push(variable);
    let count = 1;
    const pattern = (x: Word) => x === nil || x === w.cl('*') || h.kind(x) === 'pair';
    if (pattern(parts[0])) while (count < parts.length && pattern(parts[count])) ++count;
    const options = parseKeywords(w, parts, count, ['DESCRIPTION', 'ORDER', 'REQUIRED'].map(key));
    // The descriptor is literal. Only ORDER is an expression evaluated
    // in the combination's lexical environment at grouping time.
    groups.push(s.quote(s.list(variable, options.get(key('DESCRIPTION')) ?? nil,
      options.get(key('REQUIRED')) ?? nil, ...parts.slice(0, count))),
      options.get(key('ORDER')) ?? key('MOST-SPECIFIC-FIRST'));
  }
  function option(kind: string) {
    if (!forms.length || h.kind(forms[0]) !== 'pair' || h.get(forms[0], 0) !== key(kind)) return;
    return s.items(forms.shift()!).slice(1);
  }
  const parameters = s.list(...option('ARGUMENTS') ?? []);
  const gf = option('GENERIC-FUNCTION');
  if (gf && gf.length !== 1) fault('expected a generic-function variable');
  const { variables } = argumentShape(s, parameters);
  const aliases = variables.map(() => s.fresh('ARG'));
  const bindings = variables.map((name, i) => s.list(name, s.quote(aliases[i])));
  const { doc, declarations, start } = splitBody(s, forms);
  const body = s.call('MULTIPLE-VALUE-BIND', s.list(...names),
    s.internal('GROUP-METHODS', actual, ...groups), s.call('LET', s.list(...bindings), ...forms.slice(start)));
  const fn = s.call('LAMBDA', s.list(gf?.[0] ?? s.fresh('GENERIC'), actual, ...s.items(lambda)),
    ...declarations, s.call('BLOCK', name, body));
  return s.internal('DEFINE-COMBINATION', s.quote(name), doc ?? nil, fn,
    s.quote(parameters), s.quote(s.list(...aliases)));
}

export function order(s: Syntax, value: Word) {
  if (value === s.world.keyword('MOST-SPECIFIC-FIRST')) return false;
  if (value === s.world.keyword('MOST-SPECIFIC-LAST')) return true;
  fault('expected :MOST-SPECIFIC-FIRST or :MOST-SPECIFIC-LAST', 'ERROR');
}

/** Compile qualifier patterns once per grouping, then visit candidates
 * in specificity order. Only unmatched candidates can call a predicate. */
export function groupMethods(s: Syntax, machine: Machine, methods: Method[], descriptors: Word[]) {
  const w = s.world, { heap: h, nil } = w, wildcard = w.cl('*');
  const predicate = (form: Word) => {
    if (form === wildcard) return () => true;
    if (form !== nil && h.kind(form) === 'symbol') return (q: Word[]) =>
      (machine.call(form, [s.list(...q)])[0] ?? nil) !== nil;
    const { cells, tail } = spine(h, form);
    if (tail !== wildcard && tail !== nil) fault('expected qualifier pattern ending in NIL or *');
    const names = cells.map(cell => h.get(cell, 0));
    return (q: Word[]) => (tail === wildcard ? q.length >= names.length : q.length === names.length)
      && names.every((name, i) => name === wildcard || equal(w, 'EQUAL', name, q[i]));
  };
  const groups = [];
  for (let i = 0; i < descriptors.length; i += 2) {
    const [name, description, required, ...forms] = s.items(descriptors[i]);
    const describe = (qualifiers: Word[]) => {
      const args = description !== nil ? [description, ...qualifiers]
        : [s.keep(h.string('~S matching ~S')), name, s.list(...forms)];
      return text(h, machine.call(w.cl('FORMAT'), [nil, ...args])[0]);
    };
    groups.push({ describe, name, patterns: forms.map(predicate), reverse: order(s, descriptors[i + 1]),
      required: required !== nil, members: [] as Method[] });
  }
  for (const method of methods) {
    const group = groups.find(g => g.patterns.some(match => match(method.qualifiers)));
    if (!group) return machine.call(w.cl('INVALID-METHOD-ERROR'), [method.object,
      s.keep(h.string('no group matches qualifiers ~S')), s.list(...method.qualifiers)]);
    const last = group.members[group.members.length - 1];
    if (last && sameSpecializers(w, last.specializers, method.specializers))
      fault('ambiguous order for equally specific methods in ' + group.describe(method.qualifiers), 'ERROR');
    group.members.push(method);
  }
  return groups.map(({ name, required, reverse, members }) => {
    if (required && !members.length) fault('missing required method group ' + w.symbol(name).name, 'ERROR');
    if (reverse) members.reverse();
    return s.list(...members.map(m => m.object));
  });
}

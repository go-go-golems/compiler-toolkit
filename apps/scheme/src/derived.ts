import { fail, identifier, list } from './reader.ts';
import type { Atom, Datum } from './reader.ts';

// Introduce implementation bindings through the expander's hygiene table.
// Operands and user-visible binders keep the lexical keys of the input.
export function rewrite(name: string, args: Datum[], at: string, fresh: (s: string) => Atom,
  keyword: (d: Datum, name: string) => boolean): Datum {
  const group = (...items: Datum[]) => ({ at, items });
  const call = (op: string, ...items: Datum[]) => group(fresh(op), ...items);
  const formals = (params: Datum) => {
    if ('text' in params) return { fixed: [], rest: identifier(params) };
    const dot = params.items.findIndex(x => 'text' in x && x.text === '.');
    if (dot < 0) return { fixed: params.items.map(identifier) };
    if (dot !== params.items.length - 2) fail(params.at, 'expected one rest parameter');
    return { fixed: params.items.slice(0, dot).map(identifier), rest: identifier(params.items[dot + 1]) };
  };
  const num = (n: number) => fresh(String(n));
  const undef = fresh('#f');
  if (name === 'guard') {
    const [variable, ...clauses] = list(args[0]);
    if (!clauses.length || !keyword(list(clauses[clauses.length - 1])[0], 'else'))
      clauses.push(group(fresh('else'), call('raise', variable)));
    return call('%guard', call('lambda', group(variable), call('cond', ...clauses)),
      call('lambda', group(), ...args.slice(1)));
  }
  if (name === 'parameterize') {
    const params = list(args[0]).map(list);
    return call('%parameterize', call('list', ...params.map(p => p[0])), call('list', ...params.map(p => p[1])),
      call('lambda', group(), ...args.slice(1)));
  }
  if (name === 'case') {
    const key = fresh('key');
    let next: Datum = undef;
    for (let i = args.length - 1; i > 0; i--) {
      const [keys, ...forms] = list(args[i]);
      if (!keys || !forms.length) fail(at, 'expected a case clause');
      const yes = keyword(forms[0], '=>') ? group(forms[1], key) : call('begin', ...forms);
      if (keyword(keys, 'else')) {
        if (i !== args.length - 1) fail(at, 'else must be last');
        next = yes;
      } else next = call('if', call('memv', key, call('quote', keys)), yes, next);
    }
    return call('let', group(group(key, args[0])), next);
  }
  if (name === 'do') {
    const loop = fresh('loop'), vars = list(args[0]).map(list);
    const [done, ...results] = list(args[1]);
    const again = group(loop, ...vars.map(v => v[2] ?? v[0]));
    return call('let', loop, group(...vars.map(v => group(v[0], v[1]))),
      call('if', done, results.length ? call('begin', ...results) : undef,
        call('begin', ...args.slice(2), again)));
  }
  if (name === 'case-lambda') {
    const xs = fresh('xs'), size = fresh('size');
    let next: Datum = call('error', fresh('"no matching case-lambda clause"'));
    for (const clause of args.slice().reverse()) {
      const [params, ...body] = list(clause);
      const { fixed, rest } = formals(params);
      next = call('if', call(rest ? '>=' : '=', size, num(fixed.length)),
        call('apply', call('lambda', params, ...body), xs), next);
    }
    return call('lambda', xs, call('let', group(group(size, call('length', xs))), next));
  }
  if (name === 'let-values' || name === 'let*-values') {
    const pairs = list(args[0]).map(list);
    let result: Datum = call('let', group(), ...args.slice(1));
    // Capture all simultaneous producers in the outer environment. In the
    // sequential form each producer closes over earlier consumers instead.
    const temps = pairs.map((_, i) => fresh('producer' + i));
    const producers = pairs.map(([, expr]) => call('lambda', group(), expr));
    for (let i = pairs.length - 1; i >= 0; i--)
      result = call('call-with-values', name === 'let-values' ? temps[i] : producers[i],
        call('lambda', pairs[i][0], result));
    return name === 'let-values' ? call('let', group(...temps.map((t, i) => group(t, producers[i]))), result) : result;
  }
  if (name === 'define-values') {
    const { fixed, rest } = formals(args[0]);
    const tmp = fresh('results');
    // Let the usual lambda dispatcher enforce the arity of the definition.
    const collect = call('lambda', args[0], rest ? call('append', call('list', ...fixed), rest) : call('list', ...fixed));
    const defs = [call('define', tmp, call('call-with-values', call('lambda', group(), args[1]), collect))];
    fixed.forEach((id, i) => defs.push(call('define', id, call('list-ref', tmp, num(i)))));
    if (rest) defs.push(call('define', rest, call('list-tail', tmp, num(fixed.length))));
    return call('begin', ...defs);
  }
  if (name === 'define-record-type') {
    const [type, ctor, pred, ...specs] = args;
    const [create, ...params] = list(ctor).map(identifier);
    const fields = specs.map(spec => list(spec).map(identifier));
    const obj = fresh('obj'), val = fresh('val');
    const slots = fields.map(([field]) => params.find(x => x.key === field.key) ?? undef);
    const payload = call('%record-data', obj);
    const defs = [
      call('define', type, call('cons', undef, undef)),
      call('define', group(create, ...params), call('%record', call('vector', type, ...slots))),
      call('define', group(pred, obj), call('and', call('%record?', obj),
        call('eq?', type, call('vector-ref', payload, num(0))))),
    ];
    const checked = (action: Datum) => call('if', group(pred, obj), action, call('error', fresh('"wrong record type"')));
    fields.forEach(([, get, set], i) => {
      defs.push(call('define', group(get, obj), checked(call('vector-ref', payload, num(i + 1)))));
      if (set) defs.push(call('define', group(set, obj, val), checked(call('vector-set!', payload, num(i + 1), val))));
    });
    return call('begin', ...defs);
  }
  return fail(at, 'unknown derived expression ' + name);
}

import { coerce } from './coerce.ts';
import { isString } from './array-text.ts';
import { splitBody } from './environment.ts';
import type { MacroRuntime } from './expand.ts';
import { fault } from './faults.ts';
import type { Word } from './heap.ts';
import { macroLambda } from './pattern.ts';
import { bind, plan, scope, type PlaceContext } from './places.ts';
import type { Syntax } from './syntax.ts';

function defineType(s: Syntax, [name, params, ...body]: Word[]) {
  const { world: w } = s;
  if (params === undefined || w.heap.kind(name) !== 'symbol') fault('expected a type name and lambda list');
  const { start } = splitBody(s, body, true);
  const doc = body.slice(0, start).find(x => isString(w.heap, x)) ?? w.nil;
  const fn = macroLambda(s, name, params, body, 'DEFTYPE');
  const situations = s.list(w.keyword('COMPILE-TOPLEVEL'), w.keyword('LOAD-TOPLEVEL'), w.keyword('EXECUTE'));
  return s.call('EVAL-WHEN', situations, s.internal('DEFINE-TYPE', s.quote(name), s.call('FUNCTION', fn), doc));
}

function cases(s: Syntax, op: string, [key, ...clauses]: Word[], ctx: PlaceContext) {
  if (key === undefined) fault('missing dispatch key');
  const { world: w } = s;
  const value = s.fresh('KEY');
  const keys = op === 'ECASE' || op === 'CCASE';
  const options = clauses.map(c => {
    const [head, ...body] = s.items(c);
    if (head === undefined) fault('missing clause selector');
    // NIL designates no keys. (NIL) designates one. A compound type
    // always stays intact, even if its first symbol is MEMBER.
    const selectors = keys && (head === w.nil || w.heap.kind(head) === 'pair') ? s.items(head) : [head];
    const test = keys ? s.call('MEMBER', value, s.quote(s.list(...selectors)))
      : s.call('TYPEP', value, s.quote(head));
    return { head, selectors, test, action: s.call('PROGN', ...body) };
  });
  const place = op === 'CTYPECASE' || op === 'CCASE' ? plan(ctx, key) : undefined;
  const retry = s.fresh('RETRY');
  let choice = w.nil;
  if (op !== 'TYPECASE') {
    const expected = s.call(keys ? 'MEMBER' : 'OR', ...options.flatMap(option => option.selectors));
    choice = s.call('ERROR', s.quote(w.cl('TYPE-ERROR')), w.keyword('DATUM'), value,
      w.keyword('EXPECTED-TYPE'), s.quote(expected));
    if (place) {
      const replacement = s.fresh('VALUE');
      const prompt = s.call('LAMBDA', w.nil, s.call('LIST', s.internal('PROMPT-VALUE', s.quote(key))));
      const store = s.list(w.cl('STORE-VALUE'), s.list(replacement), w.keyword('INTERACTIVE'), prompt,
        bind(s, place.stores, replacement, place.write), s.call('SETQ', value, replacement), s.call('GO', retry));
      choice = s.call('RESTART-CASE', choice, store);
    }
  }
  for (let i = options.length - 1; i >= 0; i--) {
    const { head, test, action } = options[i];
    // T is also the universal type and can occur before a default.
    if (op === 'TYPECASE' && i === options.length - 1 && (head === w.t || head === w.cl('OTHERWISE'))) {
      choice = action;
    } else choice = s.call('IF', test, action, choice);
  }
  if (!place) return s.call('LET', s.list(s.list(value, key)), choice);
  const done = s.fresh('DONE');
  const loop = s.call('BLOCK', done, s.call('TAGBODY', retry, s.call('RETURN-FROM', done, choice)));
  return scope(s, place, s.call('LET', s.list(s.list(value, place.read)), loop));
}

export function installTypes(macros: MacroRuntime) {
  const { world: w, machine } = macros;
  const { types, nil, t } = w;
  machine.define('COERCE', 2, args => [coerce(w, machine, args)]);
  machine.define('SUBTYPEP', [2, 3], ([a, b, env]) => {
    const answer = types.subtype(a, b, env);
    return [answer === 'yes' ? t : nil, answer === 'unknown' ? nil : t];
  });
  machine.define('TYPE-OF', 1, ([value]) => [types.typeOf(value)]);
  machine.define('COMPILED-FUNCTION-P', 1, ([value]) => [w.heap.kind(value) === 'closure' ? t : nil]);
  machine.define('TYPEP', [2, 3], ([value, spec, env]) => [types.matches(value, spec, env) ? t : nil]);
  machine.define('CTK:DEFINE-TYPE', 3, ([name, fn, doc]) => {
    const symbol = w.symbol(name);
    symbol.typeExpander.set(fn);
    const cell = symbol.documentation('TYPE');
    if (doc === nil) cell.clear();
    else cell.set(doc);
    return [name];
  });
  macros.macro('DEFTYPE', defineType);
  for (const op of ['TYPECASE', 'ETYPECASE', 'CTYPECASE', 'ECASE', 'CCASE'])
    macros.macro(op, (s, args, ctx) => cases(s, op, args, ctx));
}

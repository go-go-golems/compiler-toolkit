import { fault } from './faults.ts';
import type { Word } from './heap.ts';
import { methodBody, parameters } from './method-syntax.ts';
import { Syntax } from './syntax.ts';

/** A method object in a CALL-METHOD operand becomes a lexical parameter
 * of the effective method. MAKE-METHOD introduces a fresh activation with
 * the replacement arguments, still using the same method parameters. */
export function expandCall(s: Syntax, token: Word, ids: Word, params: Word, method: Word, options: Word) {
  const w = s.world, h = w.heap;
  const methods = s.items(ids), refs = s.items(params), extra = s.items(options);
  if (extra.length > 1) fault('expected at most one next-method list');
  const entry = (x: Word) => {
    const i = methods.indexOf(x);
    if (i >= 0) return refs[i];
    if (h.kind(x) !== 'pair') fault('CALL-METHOD expected an applicable method', 'ERROR');
    const [op, expr, ...rest] = s.items(x);
    if (s.name(op) !== 'MAKE-METHOD' || expr === undefined || rest.length)
      fault('expected a MAKE-METHOD form');
    // The local macro expansion refers to TOKEN, shadowed lexically here.
    const args = s.list(token, w.cl('&REST'), s.fresh('IGNORED'));
    return s.call('LAMBDA', args, methodBody(s, token, [expr]));
  };
  return s.internal('CALL-METHOD', token, extra.length ? w.t : w.nil,
    entry(method), ...s.items(extra[0] ?? w.nil).map(entry));
}

/** A long combination receives forms for the :ARGUMENTS variables. The
 * variables themselves belong to an ordinary binder inside the effective
 * method. Fresh symbols prevent capture by a name in the generated form. */
export function argumentShape(s: Syntax, argumentsList: Word) {
  const { world: w } = s;
  let params = s.items(argumentsList), whole: Word | undefined;
  if (params[0] === w.cl('&WHOLE')) {
    if (params.length < 2) fault('missing whole argument variable');
    whole = params[1];
    params = params.slice(2);
  }
  const { signature, variables, ordinary } = parameters(s, s.list(...params), true);
  const at = ordinary.findIndex(x => x === w.cl('&REST') || x === w.cl('&KEY') || x === w.cl('&AUX'));
  const positional = at < 0 ? ordinary : ordinary.slice(0, at);
  const tail = at < 0 ? [] : ordinary.slice(at);
  return { signature, whole, variables: whole === undefined ? variables : [whole, ...variables], positional, tail };
}

export function effectiveLambda(s: Syntax, methods: Word[], form: Word, parametersList: Word, aliases: Word[]) {
  const w = s.world, token = s.fresh('STATE'), refs = methods.map(() => s.fresh('METHOD'));
  const method = s.fresh('METHOD'), options = s.fresh('OPTIONS');
  const expand = s.internal('EXPAND-CALL-METHOD', s.quote(token), s.quote(s.list(...methods)),
    s.quote(s.list(...refs)), method, options);
  const macro = s.list(w.cl('CALL-METHOD'), s.list(method, w.cl('&REST'), options), expand);
  let body = s.call('MACROLET', s.list(macro), form);
  if (aliases.length) {
    const { signature, whole, variables, positional, tail } = argumentShape(s, parametersList);
    const n = (x: number) => w.heap.integer(BigInt(x));
    const apply = (parameters: Word[], result: Word, args: Word) =>
      s.call('APPLY', s.call('LAMBDA', s.list(...parameters), result), args);
    // Align required and optional positions separately. Surplus optionals
    // default in the outer lambda and cannot consume actual keyword pairs.
    let values = s.call('VALUES', ...variables);
    if (tail.length) {
      const rest = signature.rest || signature.keys ? s.internal('METHOD-REST', token) : w.nil;
      values = apply(tail, values, rest);
    }
    values = apply(positional, values,
      s.internal('METHOD-POSITIONS', token, n(signature.required), n(signature.optional)));
    if (whole !== undefined)
      values = s.call('LET', s.list(s.list(whole, s.internal('METHOD-WHOLE', token))), values);
    body = s.call('MULTIPLE-VALUE-CALL', s.call('LAMBDA', s.list(...aliases), body), values);
  }
  return s.call('FUNCTION', s.call('LAMBDA', s.list(token, ...refs), body));
}

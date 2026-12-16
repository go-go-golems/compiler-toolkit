import { splitBody } from './environment.ts';
import { fault, typeFault } from './faults.ts';
import type { Signature } from './generic-dispatch.ts';
import type { Word } from './heap.ts';
import { functionName, type Syntax } from './syntax.ts';

/** Extract only call shape. The existing lambda compiler owns evaluation of
 * defaults, supplied-p bindings, declarations and lexical captures. */
export function parameters(s: Syntax, params: Word, method: boolean) {
  const w = s.world, h = w.heap;
  const words = s.items(params), required: Word[] = [], specializers: Word[] = [];
  const variables = new Set<Word>();
  const signature: Signature = { required: 0, optional: 0, rest: false, allowOtherKeys: false };
  const variable = (v: Word) => {
    if (h.kind(v) !== 'symbol' || w.symbol(v).value.constant || variables.has(v) || s.name(v)?.startsWith('&'))
      fault('expected a distinct parameter name');
    variables.add(v);
    return v;
  };
  let i = 0;
  const marker = () => i < words.length && s.name(words[i])?.startsWith('&');
  const group = (next: (v: Word) => void) => {
    while (i < words.length && !marker()) next(words[i++]);
  };
  const take = (name: string) => {
    if (words[i] !== w.cl(name)) return false;
    ++i;
    return true;
  };
  group(v => {
    if (!method || h.kind(v) !== 'pair') {
      required.push(variable(v));
      specializers.push(w.t);
    } else {
      const entry = s.items(v);
      if (entry.length !== 2) fault('expected a method variable and one specializer');
      required.push(variable(entry[0]));
      specializers.push(entry[1]);
    }
  });
  signature.required = required.length;
  const entry = (v: Word, key: boolean) => {
    const pair = h.kind(v) === 'pair';
    const parts = pair ? s.items(v) : [v];
    if (parts.length > (method ? 3 : 1)) fault('invalid parameter in generic lambda list');
    let name = parts[0], keyword: Word | undefined;
    if (key && h.kind(name) === 'pair') {
      const alias = s.items(name);
      if (alias.length !== 2 || h.kind(alias[0]) !== 'symbol') fault('expected an explicit keyword and variable');
      [keyword, name] = alias;
    }
    variable(name);
    if (parts.length === 3) variable(parts[2]);
    if (key) signature.keys!.push(keyword ?? w.keyword(w.symbol(name).name));
    else ++signature.optional;
  };
  if (take('&OPTIONAL')) group(v => entry(v, false));
  if (take('&REST')) {
    if (i === words.length) fault('missing rest parameter');
    signature.rest = true;
    variable(words[i++]);
  }
  if (take('&KEY')) {
    signature.keys = [];
    group(v => entry(v, true));
    signature.allowOtherKeys = take('&ALLOW-OTHER-KEYS');
  }
  const aux = i;
  if (method && take('&AUX')) group(v => {
    if (h.kind(v) !== 'pair') variable(v);
    else variable(s.items(v)[0]);
  });
  if (i < words.length) fault('invalid generic lambda-list keyword');
  const ordinary = [...required, ...words.slice(required.length, aux)];
  if (signature.keys && !signature.allowOtherKeys) ordinary.push(w.cl('&ALLOW-OTHER-KEYS'));
  ordinary.push(...words.slice(aux));
  return { signature, required, specializers, ordinary, variables: [...variables] };
}

function specialized(s: Syntax, form: Word) {
  const w = s.world;
  if (w.heap.kind(form) === 'symbol') return s.call('FIND-CLASS', s.quote(form));
  const parts = s.items(form);
  if (parts.length !== 2 || parts[0] !== w.cl('EQL')) fault('expected a class name or EQL form');
  return s.call('LIST', s.quote(parts[0]), parts[1]);
}

/** The invocation token is lexical. A captured #'CALL-NEXT-METHOD never
 * looks for the method that happens to be running on a later invocation. */
export function methodBody(s: Syntax, token: Word, body: Word[]) {
  const w = s.world, args = s.fresh('ARGS');
  const next = s.list(w.cl('CALL-NEXT-METHOD'), s.call('&REST', args), s.internal('METHOD-NEXT', token, args));
  const present = s.list(w.cl('NEXT-METHOD-P'), w.nil, s.internal('METHOD-NEXT-P', token));
  return s.call('FLET', s.list(next, present), ...body);
}

export function defineMethod(s: Syntax, source: Word, description: Word[], inline = false) {
  const w = s.world, h = w.heap;
  const name = functionName(w, source);
  const position = description.findIndex(x => x === w.nil || h.kind(x) === 'pair');
  if (position < 0) fault('DEFMETHOD requires a specialized lambda list');
  const qualifiers = description.slice(0, position), params = description[position];
  const { ordinary, specializers } = parameters(s, params, true);
  const body = description.slice(position + 1), { declarations, doc, start } = splitBody(s, body);
  const token = s.fresh('INVOCATION'), block = w.symbol(name).accessor ?? name;
  const code = s.call('LAMBDA', s.list(token, ...ordinary), ...declarations,
    methodBody(s, token, [s.call('BLOCK', block, ...body.slice(start))]));
  return s.internal('INSTALL-METHOD', s.quote(source), s.quote(s.list(...qualifiers)), s.quote(params),
    s.call('LIST', ...specializers.map(x => specialized(s, x))), code, doc ?? w.nil, inline ? w.t : w.nil);
}

export function defineGeneric(s: Syntax, args: Word[]) {
  if (args.length < 2) fault('DEFGENERIC requires a name and lambda list');
  const [source, params, ...options] = args, w = s.world;
  functionName(w, source);
  const entries: Word[] = [w.keyword('LAMBDA-LIST'), params];
  const methods: Word[][] = [];
  for (const option of options) {
    const [name, ...values] = s.items(option);
    if (name === w.keyword('METHOD')) methods.push(values);
    else if (name === w.cl('DECLARE')) {
      for (const decl of values) if (s.items(decl)[0] !== w.cl('OPTIMIZE')) fault('expected OPTIMIZE declaration');
    } else {
      if (name === undefined || entries.some((x, i) => !(i % 2) && x === name))
        fault('invalid or duplicate DEFGENERIC option');
      if (name === w.keyword('ARGUMENT-PRECEDENCE-ORDER') || name === w.keyword('METHOD-COMBINATION')) {
        if (!values.length) fault('missing DEFGENERIC option argument');
        entries.push(name, s.list(...values));
      } else {
        if (values.length !== 1) fault('expected one DEFGENERIC option argument');
        entries.push(name, values[0]);
      }
    }
  }
  const ensure = s.internal('DEFINE-GENERIC', s.quote(source), s.quote(s.list(...entries)));
  if (!methods.length) return ensure;
  const fn = s.fresh('GENERIC');
  return s.call('LET', s.list(s.list(fn, ensure)), ...methods.map(m => defineMethod(s, source, m, true)), fn);
}

export function classDesignator(s: Syntax, value: Word) {
  const w = s.world;
  if (w.types.isClass(value)) return value;
  if (w.heap.kind(value) === 'symbol') return w.types.requireClass(value);
  return typeFault(w, value, 'CLASS', 'expected class object or name');
}

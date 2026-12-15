import { isString } from './array-text.ts';
import { splitBody } from './environment.ts';
import type { Word } from './heap.ts';
import type { Syntax } from './syntax.ts';

export { plan, scope, bind };

export type PlaceContext = {
  syntax: Syntax
  expand: (form: Word) => Word
  custom: (place: Word) => Word[] | undefined
};

type Plan = {
  temps: Word[]
  forms: Word[]
  stores: Word[]
  write: Word
  read: Word
};

function unpackPlan(s: Syntax, packet: Word[]): Plan {
  if (packet.length !== 5) throw Error('a SETF expander must return five values');
  const [names, values, variables, write, read] = packet.map(s.keep);
  const temps = s.items(names), forms = s.items(values), stores = s.items(variables);
  if (temps.length !== forms.length) throw Error('SETF temporary and value counts differ');
  return { temps, forms, stores, write, read };
}

export function placeExpansion(ctx: PlaceContext, place: Word): Word[] {
  const s = ctx.syntax, p = plan(ctx, place);
  return [s.list(...p.temps), s.list(...p.forms), s.list(...p.stores), p.write, p.read];
}

function save(s: Syntax, forms: Word[]) {
  return { temps: forms.map(() => s.fresh()), forms };
}

function scope(s: Syntax, { temps, forms }: Pick<Plan, 'temps' | 'forms'>, body: Word) {
  if (!temps.length) return body;
  const bindings = temps.map((v, i) => s.list(v, forms[i]));
  return s.call('LET*', s.list(...bindings), body);
}

function bind(s: Syntax, stores: Word[], value: Word, body: Word) {
  if (stores.length === 1) return scope(s, { temps: stores, forms: [value] }, body);
  return s.call('MULTIPLE-VALUE-BIND', s.list(...stores), value, body);
}

function valuesPlan(s: Syntax, plans: Plan[]): Plan {
  const stores = plans.map(p => p.stores[0] ?? s.fresh('IGNORED'));
  // A nested VALUES receives a single value. Its remaining stores are NIL.
  const writes = plans.map(p => p.stores.length <= 1 ? p.write :
    s.call('LET', s.list(...p.stores.slice(1)), p.write));
  return {
    temps: plans.flatMap(p => p.temps), forms: plans.flatMap(p => p.forms), stores,
    write: s.call('PROGN', ...writes, s.call('VALUES', ...stores)),
    read: s.call('VALUES', ...plans.map(p => p.read)),
  };
}

function plan(ctx: PlaceContext, place: Word): Plan {
  const s = ctx.syntax, { world: w } = s;
  // An explicit expander wins over an ordinary macro. Repeat the lookup
  // after each macro step, including a symbol macro used as an lvalue.
  const seen = new Set<Word>();
  for (;;) {
    if (seen.has(place)) throw Error('cyclic place expansion');
    seen.add(place);
    if (w.heap.kind(place) === 'pair') {
      const custom = ctx.custom(place);
      if (custom) return unpackPlan(s, custom);
    }
    const expanded = ctx.expand(place);
    if (expanded === place) break;
    place = s.keep(expanded);
  }
  const store = s.fresh('NEW'), stores = [store];
  if (w.heap.kind(place) === 'symbol') {
    if (w.symbol(place).value.constant) throw Error('cannot assign a constant');
    return { temps: [], forms: [], stores, write: s.call('SETQ', place, store), read: place };
  }
  if (w.heap.kind(place) !== 'pair') throw Error('expected a place');
  const [op, ...args] = s.items(place);
  if (w.heap.kind(op) !== 'symbol') throw Error('expected a place accessor');
  const name = s.name(op);
  switch (name) {
    case 'VALUES': return valuesPlan(s, args.map(x => plan(ctx, x)));
    case 'THE': {
      if (args.length !== 2) throw Error('THE requires a type and place');
      const p = plan(ctx, args[1]);
      const checked = s.call('THE', args[0], s.call('VALUES', ...p.stores));
      return { ...p, write: bind(s, p.stores, checked, p.write), read: s.call('THE', args[0], p.read) };
    }
    case 'GETF': {
      if (args.length < 2 || args.length > 3) throw Error('expected place, indicator and optional default in GETF');
      const p = plan(ctx, args[0]), { temps, forms } = save(s, args.slice(1));
      const put = s.internal('PUTF', p.read, temps[0], store);
      return { temps: [...p.temps, ...temps], forms: [...p.forms, ...forms], stores,
        write: s.call('PROGN', bind(s, p.stores, put, p.write), store),
        read: s.call('GETF', p.read, ...temps) };
    }
    case 'LDB': case 'MASK-FIELD': {
      if (args.length !== 2) throw Error(name + ' requires a byte and place');
      const p = plan(ctx, args[1]), spec = s.fresh('BYTE');
      const put = s.call(name === 'LDB' ? 'DPB' : 'DEPOSIT-FIELD', store, spec, p.read);
      return { temps: [spec, ...p.temps], forms: [args[0], ...p.forms], stores,
        write: s.call('PROGN', bind(s, p.stores, put, p.write), store),
        read: s.call(name, spec, p.read) };
    }
    case 'APPLY': {
      if (args.length < 2 || w.heap.kind(args[0]) !== 'pair') throw Error('expected a function name in APPLY place');
      const [fn, accessor, ...extra] = s.items(args[0]);
      if (fn !== w.cl('FUNCTION') || accessor === undefined || w.heap.kind(accessor) !== 'symbol' || extra.length)
        throw Error('expected a function name in APPLY place');
      const { temps, forms } = save(s, args.slice(1));
      const writer = s.call('FUNCTION', s.call('SETF', accessor));
      return { temps, forms, stores, write: s.call('APPLY', writer, store, ...temps),
        read: s.call('APPLY', args[0], ...temps) };
    }
    default: {
      const { temps, forms } = save(s, args);
      const writer = s.call('FUNCTION', s.call('SETF', op));
      return { temps, forms, stores, write: s.call('FUNCALL', writer, store, ...temps), read: s.list(op, ...temps) };
    }
  }
}

/** Read-modify-write reads the location *after* evaluating following arguments. */
function update(s: Syntax, p: Plan, after: Word[], compute: (read: Word, ...args: Word[]) => Word) {
  const saved = save(s, after);
  const value = compute(p.read, ...saved.temps);
  return scope(s, p, scope(s, saved, bind(s, p.stores, value, p.write)));
}

function parallel(s: Syntax, plans: Plan[], values: Word[]) {
  let body = s.call('PROGN', ...plans.map(p => p.write), s.world.nil);
  for (let i = plans.length - 1; i >= 0; i--) {
    const p = plans[i];
    body = scope(s, p, bind(s, p.stores, values[i], body));
  }
  return body;
}

function exchange(s: Syntax, plans: Plan[], last?: Word) {
  if (!plans.length) return s.world.nil;
  const tail = plans[plans.length - 1];
  let body = s.call('PROGN', ...plans.map(p => p.write), s.world.nil);
  // Capture each packet in the receiving place's store variables before
  // running any writers. SHIFTF returns only the first place's old
  // primary value, even when that location receives multiple stores.
  if (last !== undefined) body = bind(s, tail.stores, last, body);
  for (let i = plans.length - 1; i > 0; i--)
    body = bind(s, plans[i - 1].stores, plans[i].read, body);
  body = last === undefined ? bind(s, tail.stores, plans[0].read, body)
    : s.call('PROG1', plans[0].read, body);
  for (let i = plans.length - 1; i >= 0; i--) body = scope(s, plans[i], body);
  return body;
}

export function assignment(ctx: PlaceContext, op: string, args: Word[]): Word {
  const s = ctx.syntax, { world: w } = s;
  const check = (min: number, max = min) => {
    if (args.length < min || args.length > max) throw Error('wrong argument count for ' + op);
  };
  const variable = (x: Word) => {
    if (w.heap.kind(x) !== 'symbol') throw Error('expected a variable in ' + op);
    return x;
  };
  switch (op) {
    case 'MULTIPLE-VALUE-SETQ': {
      check(2);
      if (args[0] === w.nil) return s.call('VALUES', args[1]);
      const places = s.call('VALUES', ...s.items(args[0]).map(variable));
      return s.call('VALUES', assignment(ctx, 'SETF', [places, args[1]]));
    }
    case 'SETF': case 'PSETF': case 'PSETQ': {
      if (args.length % 2) throw Error('expected place and value pairs in ' + op);
      const plans: Plan[] = [], values: Word[] = [];
      for (let i = 0; i < args.length; i += 2) {
        plans.push(plan(ctx, op === 'PSETQ' ? variable(args[i]) : args[i]));
        values.push(args[i + 1]);
      }
      if (op !== 'SETF') return parallel(s, plans, values);
      return s.call('PROGN', ...plans.map((p, i) => scope(s, p, bind(s, p.stores, values[i], p.write))));
    }
    case 'ROTATEF': return exchange(s, args.map(x => plan(ctx, x)));
    case 'SHIFTF':
      check(2, Infinity);
      return exchange(s, args.slice(0, -1).map(x => plan(ctx, x)), args[args.length - 1]);
    case 'INCF': case 'DECF': {
      check(1, 2);
      return update(s, plan(ctx, args[0]), args.slice(1), (old, delta = w.heap.integer(1n)) =>
        s.call(op === 'INCF' ? '+' : '-', old, delta));
    }
    case 'PUSH': case 'PUSHNEW': {
      check(2, op === 'PUSH' ? 2 : Infinity);
      const item = save(s, [args[0]]);
      return scope(s, item, update(s, plan(ctx, args[1]), args.slice(2), (old, ...keys) =>
        s.call(op === 'PUSH' ? 'CONS' : 'ADJOIN', item.temps[0], old, ...keys)));
    }
    case 'POP': {
      check(1);
      const p = plan(ctx, args[0]), old = save(s, [p.read]);
      const store = bind(s, p.stores, s.call('CDR', old.temps[0]), p.write);
      return scope(s, p, scope(s, old, s.call('PROG1', s.call('CAR', old.temps[0]), store)));
    }
    case 'REMF': {
      check(2);
      const p = plan(ctx, args[0]), key = save(s, [args[1]]);
      const next = s.fresh('PLIST'), found = s.fresh('FOUND');
      const result = s.call('WHEN', found, bind(s, p.stores, next, p.write), found);
      return scope(s, p, scope(s, key, bind(s, [next, found], s.internal('REMF', p.read, key.temps[0]), result)));
    }
    default: throw Error('unknown assignment ' + op);
  }
}

/** DEFSETF binds parameter names to fresh symbols at expansion time. The
 * emitted lambda binds those symbols to values at run time. In particular a
 * computed keyword name cannot be matched while expanding the place. */
function writerParameters(s: Syntax, parameters: Word[]) {
  const { world: w } = s;
  const aliases: Word[] = [], names: Word[] = [], descriptors: Word[] = [];
  let environment: Word | undefined, keys = false;
  function parameter(v: Word) {
    w.symbol(v);
    aliases.push(s.call('LIST', s.quote(v), v));
    names.push(v);
    return v;
  }
  for (let i = 0; i < parameters.length; i++) {
    const entry = parameters[i], name = s.name(entry);
    if (name === '&ENVIRONMENT') {
      if (++i === parameters.length) throw Error('missing DEFSETF environment variable');
      environment = parameters[i];
      continue;
    }
    if (name?.startsWith('&')) {
      if (name === '&KEY') keys = true;
      if (!['&REST', '&OPTIONAL', '&KEY', '&ALLOW-OTHER-KEYS'].includes(name))
        throw Error('unexpected DEFSETF keyword ' + name);
      descriptors.push(s.quote(entry));
      continue;
    }
    if (!keys && w.heap.kind(entry) === 'symbol') {
      descriptors.push(parameter(entry));
      continue;
    }
    const parts = w.heap.kind(entry) === 'pair' ? s.items(entry) : [entry];
    if (!parts.length || parts.length > 3) throw Error('invalid DEFSETF parameter');
    const [target, init, supplied] = parts;
    const descriptor: Word[] = [];
    // Default expressions can refer to preceding source parameter names.
    if (init !== undefined) descriptor.push(aliases.length
      ? s.call('LIST', s.quote(w.cl('LET')), s.call('LIST', ...aliases), s.quote(init))
      : s.quote(init));
    if (keys) {
      const pair = w.heap.kind(target) === 'pair' ? s.items(target) : [w.keyword(w.symbol(target).name), target];
      if (pair.length !== 2) throw Error('invalid DEFSETF keyword parameter');
      descriptor.unshift(s.call('LIST', s.quote(pair[0]), parameter(pair[1])));
    } else descriptor.unshift(parameter(target));
    if (supplied !== undefined) descriptor.push(parameter(supplied));
    descriptors.push(s.call('LIST', ...descriptor));
  }
  return { environment, names, lambdaList: s.call('LIST', ...descriptors) };
}

export function defsetf(s: Syntax, args: Word[]): Word {
  const [accessor, spec, ...rest] = args, { world: w } = s;
  if (args.length < 2) throw Error('expected accessor and writer in DEFSETF');
  w.symbol(accessor);
  const forms = s.fresh('FORMS'), temps = s.fresh('TEMPS'), ignored = s.fresh();
  const bindings = [s.list(temps, s.call('MAPCAR', s.call('LAMBDA', s.list(ignored), s.call('GENSYM')), forms))];
  const pattern = [w.cl('&REST'), forms];
  const fresh = (v: Word) => bindings.push(s.list(v, s.call('GENSYM')));
  let stores: Word[], write: Word, doc: Word | undefined;
  if (w.heap.kind(spec) === 'symbol' && spec !== w.nil) {
    if (rest.length > 1) throw Error('too many arguments in short DEFSETF');
    doc = rest[0];
    stores = [s.fresh('STORE')];
    fresh(stores[0]);
    write = s.call('CONS', s.quote(spec), s.call('APPEND', temps, s.call('LIST', ...stores)));
  } else {
    if (!rest.length) throw Error('expected DEFSETF store variables');
    const { environment, names, lambdaList } = writerParameters(s, s.items(spec));
    if (environment !== undefined) pattern.unshift(w.cl('&ENVIRONMENT'), environment);
    stores = s.items(rest[0]);
    names.forEach(fresh);
    stores.forEach(fresh);
    const body = rest.slice(1);
    const { declarations, start } = splitBody(s, body);
    doc = body.slice(0, start).find(x => isString(w.heap, x));
    const expansion = s.call('BLOCK', accessor, s.call('LOCALLY', ...declarations, ...body.slice(start)));
    const lambda = s.call('LIST', s.quote(w.cl('LAMBDA')), lambdaList, expansion);
    write = s.call('CONS', lambda, temps);
  }
  const read = s.call('CONS', s.quote(accessor), temps);
  const values = s.call('VALUES', temps, forms, s.call('LIST', ...stores), write, read);
  return s.call('DEFINE-SETF-EXPANDER', accessor, s.list(...pattern), ...(doc === undefined ? [] : [doc]),
    s.call('LET', s.list(...bindings), values));
}

export function modifyMacro(s: Syntax, args: Word[]): Word {
  if (args.length < 3 || args.length > 4) throw Error('wrong argument count for DEFINE-MODIFY-MACRO');
  const [name, params, fn, ...doc] = args, { world: w } = s;
  const env = s.fresh('ENV'), place = s.fresh('PLACE'), parameters = s.items(params);
  const names: Word[] = [];
  let rest = w.nil;
  for (let i = 0; i < parameters.length; i++) {
    const p = parameters[i], marker = s.name(p);
    if (marker === '&OPTIONAL') continue;
    if (marker === '&REST') {
      if (i + 2 !== parameters.length) throw Error('expected one rest variable in DEFINE-MODIFY-MACRO');
      rest = parameters[++i];
    } else {
      if (marker?.startsWith('&')) throw Error('unexpected DEFINE-MODIFY-MACRO keyword ' + marker);
      names.push(w.heap.kind(p) === 'pair' ? s.items(p)[0] : p);
    }
  }
  const pattern = s.list(w.cl('&ENVIRONMENT'), env, place, ...parameters);
  const packet = s.call('MULTIPLE-VALUE-LIST', s.call('GET-SETF-EXPANSION', place, env));
  const body = s.internal('MODIFY-EXPANSION', packet, s.quote(fn), s.call('LIST*', ...names, rest));
  return s.call('DEFMACRO', name, pattern, ...doc, body);
}

export function modifyExpansion(s: Syntax, packet: Word, fn: Word, forms: Word) {
  return update(s, unpackPlan(s, s.items(packet)), s.items(forms), (old, ...args) => s.list(fn, old, ...args));
}

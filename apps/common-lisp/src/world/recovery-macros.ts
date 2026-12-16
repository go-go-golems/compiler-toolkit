import { isString } from './array-text.ts';
import type { MacroRuntime } from './expand.ts';
import { fault } from './faults.ts';
import type { Word } from './heap.ts';
import type { PlaceContext } from './places.ts';
import { plan, scope, bind } from './places.ts';
import type { Syntax } from './syntax.ts';

function arity(args: Word[], min: number, max = min) {
  if (args.length < min || args.length > max) fault('wrong number of recovery macro arguments');
}

function lambda(s: Syntax, params: Word, ...body: Word[]) {
  return s.call('FUNCTION', s.call('LAMBDA', params, ...body));
}

/** LET evaluates the entire new group before changing the dynamic binding. */
function push(s: Syntax, name: string, group: Word, ...body: Word[]) {
  const stack = s.world.package('CTK').intern(name);
  return s.call('LET', s.list(s.list(stack, s.call('CONS', group, stack))), ...body);
}

function handlers(s: Syntax, pairs: Word[], ...body: Word[]) {
  return push(s, '*HANDLERS*', s.call('LIST', ...pairs), ...body);
}

function restartGroup(s: Syntax, definitions: Word[], body: (group: Word) => Word) {
  const group = s.fresh('RESTARTS');
  return s.call('LET', s.list(s.list(group, s.call('LIST', ...definitions))),
    push(s, '*RESTARTS*', group, body(group)));
}

/** Normal completion exits FINISHED with the entire packet. Each selected
 * handler or restart exits SELECTED with a thunk, called only after unwind. */
function dispatch(s: Syntax, generate: (selected: Word) => Word) {
  const selected = s.fresh('SELECTED'), finished = s.fresh('FINISHED');
  return s.call('BLOCK', finished, s.call('FUNCALL',
    s.call('BLOCK', selected, s.call('RETURN-FROM', finished, generate(selected)))));
}

function handlerCase(s: Syntax, args: Word[]) {
  arity(args, 1, Infinity);
  const [expression, ...clauses] = args;
  return dispatch(s, selected => {
    const pairs: Word[] = [];
    let normal: Word | undefined;
    for (const clause of clauses) {
      const parts = s.items(clause);
      arity(parts, 2, Infinity);
      const [type, params, ...body] = parts;
      if (type === s.world.keyword('NO-ERROR')) {
        if (normal !== undefined) fault('duplicate :NO-ERROR clause');
        normal = lambda(s, params, ...body);
        continue;
      }
      const names = s.items(params);
      arity(names, 0, 1);
      const caught = s.fresh('CONDITION');
      // Even a SPECIAL clause variable is bound after the handler returns.
      const bindings = names.length ? s.list(s.list(names[0], caught)) : s.world.nil;
      const thunk = lambda(s, s.world.nil, s.call('LET', bindings, ...body));
      const handler = lambda(s, s.list(caught), s.call('RETURN-FROM', selected, thunk));
      pairs.push(s.call('CONS', s.quote(type), handler));
    }
    const value = handlers(s, pairs, expression);
    return normal === undefined ? value : s.call('MULTIPLE-VALUE-CALL', normal, value);
  });
}

/** RESTART-BIND evaluates option forms in source order. RESTART-CASE
 * instead supplies function names, lambda expressions or a report string. */
function makeRestart(s: Syntax, name: Word, fn: Word | ((body: Word[]) => Word), args: Word[]) {
  const { world: w } = s;
  if (w.heap.kind(name) !== 'symbol') fault('expected a restart name');
  const clause = typeof fn === 'function';
  const options = ['REPORT', 'INTERACTIVE', 'TEST'].map(k => w.keyword(clause ? k : k + '-FUNCTION'));
  const values = [w.nil, w.nil, w.nil], bindings: Word[] = [];
  function save(form: Word) {
    const temp = s.fresh();
    bindings.push(s.list(temp, form));
    return temp;
  }
  let action = clause ? w.nil : save(fn);
  let i = 0;
  for (; i < args.length; i += 2) {
    const index = options.indexOf(args[i]);
    if (index < 0) {
      if (clause) break;
      fault('unknown RESTART-BIND option');
    }
    if (i + 1 >= args.length) fault('missing restart option value');
    const value = args[i + 1];
    const expression = clause
      ? (index === 0 && isString(w.heap, value) ? value : s.call('FUNCTION', value))
      : save(value);
    if (values[index] === w.nil) values[index] = expression;
  }
  if (clause) action = fn(args.slice(i));
  const init = s.internal('MAKE-RESTART', s.quote(name), action, ...values);
  return bindings.length ? s.call('LET*', s.list(...bindings), init) : init;
}

function associated(ctx: PlaceContext, expression: Word, group: Word) {
  const { syntax: s } = ctx, { world: w } = s;
  const seen = new Set<Word>();
  for (;;) {
    if (seen.has(expression)) fault('cyclic restart expression expansion');
    seen.add(expression);
    const expanded = ctx.expand(expression);
    if (expanded === expression) break;
    expression = s.keep(expanded);
  }
  if (w.heap.kind(expression) === 'pair') {
    const op = w.heap.get(expression, 0);
    if (['SIGNAL', 'ERROR', 'WARN', 'CERROR'].includes(s.name(op) ?? ''))
      return s.internal('ASSOCIATED-SIGNAL', s.quote(op), group, ...s.items(expression).slice(1));
  }
  return expression;
}

function restartCase(s: Syntax, args: Word[], ctx: PlaceContext) {
  arity(args, 1, Infinity);
  const [expression, ...clauses] = args;
  return dispatch(s, selected => {
    const definitions = clauses.map(clause => {
      const parts = s.items(clause);
      arity(parts, 2, Infinity);
      const [name, params, ...body] = parts;
      return makeRestart(s, name, forms => {
        const actual = s.fresh('ARGUMENTS');
        const invoke = s.call('APPLY', lambda(s, params, ...forms), actual);
        const thunk = lambda(s, s.world.nil, invoke);
        return lambda(s, s.list(s.world.cl('&REST'), actual), s.call('RETURN-FROM', selected, thunk));
      }, body);
    });
    return restartGroup(s, definitions, group => associated(ctx, expression, group));
  });
}

function text(s: Syntax, value: string) {
  return s.keep(s.world.heap.string(value));
}

function checkType(s: Syntax, args: Word[], ctx: PlaceContext) {
  arity(args, 2, 3);
  const { world: w } = s;
  const [place, type, description] = args;
  const p = plan(ctx, place);
  const retry = s.fresh('RETRY'), value = s.fresh('DATUM'), replacement = s.fresh('REPLACEMENT');
  const error = s.call('ERROR', s.quote(w.cl('SIMPLE-TYPE-ERROR')),
    w.keyword('DATUM'), value, w.keyword('EXPECTED-TYPE'), s.quote(type),
    w.keyword('FORMAT-CONTROL'), text(s, 'The value of ~S is ~S, expected ~A.'),
    w.keyword('FORMAT-ARGUMENTS'), s.call('LIST', s.quote(place), value, description ?? s.quote(type)));
  const interactive = s.call('LAMBDA', w.nil, s.call('LIST', s.internal('PROMPT-VALUE', s.quote(place))));
  const store = s.list(w.cl('STORE-VALUE'), s.list(replacement),
    w.keyword('REPORT'), text(s, 'Supply a new value.'),
    w.keyword('INTERACTIVE'), interactive,
    bind(s, p.stores, replacement, p.write), s.call('GO', retry));
  // The address is stable over retries. Read again after the writer has run.
  const check = s.call('LET', s.list(s.list(value, p.read)),
    s.call('IF', s.call('TYPEP', value, s.quote(type)), w.nil, s.call('RESTART-CASE', error, store)));
  return scope(s, p, s.call('TAGBODY', retry, check));
}

function assertion(s: Syntax, args: Word[], ctx: PlaceContext) {
  arity(args, 1, Infinity);
  const { world: w } = s;
  const [test, places = w.nil, ...datum] = args;
  const retry = s.fresh('RETRY');
  const changes = s.items(places).map(place => {
    const p = plan(ctx, place), change = s.fresh('CHANGE'), value = s.fresh('VALUE');
    const ask = s.internal('PROMPT-ASSERT', s.quote(place), p.read);
    return scope(s, p, s.call('MULTIPLE-VALUE-BIND', s.list(change, value), ask,
      s.call('IF', change, bind(s, p.stores, value, p.write))));
  });
  const error = datum.length ? s.call('ERROR', ...datum)
    : s.call('ERROR', text(s, 'Assertion failed: ~S'), s.quote(test));
  const action = s.list(w.cl('CONTINUE'), w.nil,
    w.keyword('REPORT'), text(s, 'Retry the assertion.'),
    w.keyword('INTERACTIVE'), s.call('LAMBDA', w.nil, ...changes, w.nil), s.call('GO', retry));
  return s.call('TAGBODY', retry, s.call('IF', test, w.nil, s.call('RESTART-CASE', error, action)));
}

/** Recovery forms need no new VM control operations. Only the dynamic group
 * representation is shared with the signaling and restart services. */
export function installRecoveryMacros(macros: MacroRuntime): void {
  macros.macro('HANDLER-BIND', (s, args) => {
    arity(args, 1, Infinity);
    const pairs = s.items(args[0]).map(binding => {
      const parts = s.items(binding);
      arity(parts, 2);
      return s.call('CONS', s.quote(parts[0]), parts[1]);
    });
    return handlers(s, pairs, ...args.slice(1));
  });
  macros.macro('HANDLER-CASE', handlerCase);
  macros.macro('IGNORE-ERRORS', (s, args) => {
    const caught = s.fresh('ERROR');
    return s.call('HANDLER-CASE', s.call('PROGN', ...args),
      s.list(s.world.cl('ERROR'), s.list(caught), s.call('VALUES', s.world.nil, caught)));
  });
  macros.macro('RESTART-BIND', (s, args) => {
    arity(args, 1, Infinity);
    const definitions = s.items(args[0]).map(binding => {
      const parts = s.items(binding);
      arity(parts, 2, Infinity);
      const [name, fn, ...options] = parts;
      return makeRestart(s, name, fn, options);
    });
    return restartGroup(s, definitions, () => s.call('PROGN', ...args.slice(1)));
  });
  macros.macro('RESTART-CASE', restartCase);
  macros.macro('WITH-CONDITION-RESTARTS', (s, args) => {
    arity(args, 2, Infinity);
    return push(s, '*ASSOCIATIONS*', s.call('CONS', args[0], args[1]), ...args.slice(2));
  });
  macros.macro('WITH-SIMPLE-RESTART', (s, args) => {
    arity(args, 1, Infinity);
    const spec = s.items(args[0]);
    arity(spec, 2, Infinity);
    const stream = s.fresh('STREAM');
    const report = s.call('LAMBDA', s.list(stream), s.call('FORMAT', stream, ...spec.slice(1)));
    return s.call('RESTART-CASE', s.call('PROGN', ...args.slice(1)),
      s.list(spec[0], s.world.nil, s.world.keyword('REPORT'), report, s.call('VALUES', s.world.nil, s.world.t)));
  });
  macros.macro('CHECK-TYPE', checkType);
  macros.macro('ASSERT', assertion);
}

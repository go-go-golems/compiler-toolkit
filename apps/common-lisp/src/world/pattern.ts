import { splitBody } from './environment.ts';
import { fault } from './faults.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import { unpack } from './list.ts';
import type { Syntax } from './syntax.ts';
import type { World } from './world.ts';

export { quasiquote } from './quasiquote.ts';

/** The ordinary VM evaluates every default and binding. These operations only
 * check shape and extract keyword fields, including the distinction NIL/absent. */
export function patternPrimitives(world: World): Map<string, (args: Word[]) => Word[]> {
  const { heap, nil, t } = world;
  return new Map<string, (args: Word[]) => Word[]>([
    ['CTK:PATTERN-HEAD', ([cursor]) => {
      if (heap.kind(cursor) !== 'pair') fault('destructuring expected another element');
      return [heap.get(cursor, 0)];
    }],
    ['CTK:PATTERN-END', ([cursor]) => {
      if (cursor !== nil) fault('destructuring expected the end of the list');
      return [nil];
    }],
    ['CTK:PATTERN-KEYS', ([cursor, keys, open]) => {
      const known = unpack(world, keys);
      const pairs = parseKeywords(world, unpack(world, cursor), 0, known, open !== nil);
      const fields = known.flatMap(k => [pairs.has(k) ? t : nil, pairs.get(k) ?? nil]);
      return [heap.allocate('vector', fields)];
    }],
  ]);
}

type Invocation = { form: Word, environment: Word, defaultArgument: Word };
type Definition = 'DEFMACRO' | 'DEFINE-COMPILER-MACRO' | 'DEFINE-SETF-EXPANDER' | 'DEFTYPE';

export function macroLambda(s: Syntax, name: Word, params: Word, body: Word[], kind: Definition = 'DEFMACRO'): Word {
  const { world } = s;
  const form = s.fresh('FORM'), environment = s.fresh('ENVIRONMENT');
  const direct = s.call('CDR', form);
  const args = kind === 'DEFINE-COMPILER-MACRO'
    ? s.call('IF', s.call('EQ', s.call('CAR', form), s.quote(world.cl('FUNCALL'))), s.call('CDDR', form), direct)
    : direct;
  // A SPECIAL declaration belongs on the bindings. Only the executable forms
  // go inside the implicit block. A sole string is itself executable.
  const { declarations, doc, start } = splitBody(s, body, true);
  const block = s.call('BLOCK', world.symbol(name).accessor ?? name, ...body.slice(start));
  const defaultArgument = kind === 'DEFTYPE' ? s.quote(world.cl('*')) : world.nil;
  const bindings = plan(s, params, args, { form, environment, defaultArgument });
  return s.call('LAMBDA', s.list(form, environment), ...(doc === undefined ? [] : [doc]),
    s.call('LET*', bindings, ...declarations, block));
}

export function destructure(s: Syntax, params: Word, valueForm: Word, body: Word[]): Word {
  return s.call('LET*', plan(s, params, valueForm), ...body);
}

/** Emit one sequential binding list. Each cursor names a particular tail,
 * so nested subpatterns neither re-evaluate expressions nor copy rest lists. */
function plan(s: Syntax, params: Word, value: Word, invocation?: Invocation): Word {
  const { world } = s;
  const { heap, nil, t } = world;
  const bindings: Word[] = [];
  const names = new Set<Word>(), active = new Set<Word>();

  function save(expression: Word) {
    const temp = s.fresh();
    bindings.push(s.list(temp, expression));
    return temp;
  }
  function variable(name: Word, expression: Word) {
    if (heap.kind(name) !== 'symbol' || name === nil || name === t ||
        world.symbol(name).home === world.package('KEYWORD') || s.name(name)?.startsWith('&'))
      throw Error('expected a destructuring variable');
    if (names.has(name)) throw Error('duplicate destructuring variable');
    names.add(name);
    bindings.push(s.list(name, expression));
  }
  function bind(target: Word, expression: Word) {
    if (target === nil || heap.kind(target) === 'pair') level(target, save(expression));
    else variable(target, expression);
  }
  function spec(x: Word, n: number) {
    const parts = heap.kind(x) === 'symbol' ? [x] : s.items(x);
    if (!parts.length || parts.length > n) throw Error('invalid destructuring parameter');
    return parts;
  }
  function choose([target, init = invocation?.defaultArgument ?? nil, supplied]: Word[], present: Word, actual: Word) {
    bind(target, s.call('IF', present, actual, init));
    if (supplied !== undefined) variable(supplied, present);
  }

  function level(pattern: Word, cursor: Word, call?: Invocation) {
    if (active.has(pattern)) throw Error('circular destructuring pattern');
    active.add(pattern);
    const parts: Word[] = [];
    const seen = new Set<Word>();
    let tail = pattern;
    while (heap.kind(tail) === 'pair') {
      if (seen.has(tail)) throw Error('circular destructuring pattern');
      seen.add(tail);
      parts.push(heap.get(tail, 0));
      tail = heap.get(tail, 1);
    }
    if (tail !== nil) parts.push(world.cl('&REST'), tail);
    let i = 0;
    function marker() {
      const name = i < parts.length ? s.name(parts[i]) : undefined;
      return name?.startsWith('&') ? name : undefined;
    }
    function take(keyword: string) {
      if (marker() !== keyword) return false;
      i++;
      return true;
    }
    function next() {
      if (i === parts.length || marker()) throw Error('missing destructuring parameter');
      return parts[i++];
    }
    function group() {
      const start = i;
      while (i < parts.length && !marker()) i++;
      return parts.slice(start, i);
    }

    const whole = take('&WHOLE') ? next() : undefined;
    // &ENVIRONMENT binds before any default, including defaults inside &WHOLE.
    const env = parts.indexOf(world.cl('&ENVIRONMENT'));
    if (env !== -1) {
      if (!call || env + 1 === parts.length) throw Error('invalid &ENVIRONMENT parameter');
      variable(parts[env + 1], call.environment);
      parts.splice(env, 2);
    }
    if (whole !== undefined) bind(whole, call?.form ?? cursor);
    for (const target of group()) {
      bind(target, s.internal('PATTERN-HEAD', cursor));
      cursor = save(s.call('CDR', cursor));
    }
    if (take('&OPTIONAL')) for (const item of group()) {
      const present = save(s.call('NOT', s.call('ENDP', cursor)));
      choose(spec(item, 3), present, s.call('CAR', cursor));
      cursor = save(s.call('CDR', cursor));
    }
    const rest = take('&REST') || take('&BODY');
    if (rest) bind(next(), cursor);
    if (take('&KEY')) {
      const keys: Word[] = [];
      const fields = group().map(item => {
        const field = spec(item, 3);
        if (heap.kind(field[0]) === 'symbol') keys.push(world.keyword(world.symbol(field[0]).name));
        else {
          const pair = s.items(field[0]);
          if (pair.length !== 2 || heap.kind(pair[0]) !== 'symbol') throw Error('invalid destructuring keyword');
          keys.push(pair[0]);
          field[0] = pair[1];
        }
        return field;
      });
      const open = take('&ALLOW-OTHER-KEYS');
      const parsed = save(s.internal('PATTERN-KEYS', cursor, s.quote(s.list(...keys)), open ? t : nil));
      const field = (index: number) => s.call('SVREF', parsed, heap.integer(BigInt(index)));
      fields.forEach((entry, j) => choose(entry, field(2 * j), field(2 * j + 1)));
    } else if (!rest) save(s.internal('PATTERN-END', cursor));
    if (take('&AUX')) for (const item of group()) {
      const [name, init = nil] = spec(item, 2);
      variable(name, init);
    }
    if (i !== parts.length) throw Error('misplaced destructuring lambda-list keyword');
    active.delete(pattern);
  }

  level(params, save(value), invocation);
  return s.list(...bindings);
}

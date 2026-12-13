import { fail, identifier, list } from './reader.ts';
import type { Atom, Datum } from './reader.ts';
import { primitives } from './core.ts';
import type { Binding, Core, Expr, Initializer, Procedure } from './core.ts';

type Entry = { kind: 'keyword' | 'primitive'; name: string }
  | { kind: 'variable'; binding: Binding }
  | { kind: 'macro'; expand: (operands: Datum[], at: string) => Datum };
type Scope = Map<string, Entry>;
const keywords = ['if', 'begin', 'lambda', 'let', 'let*', 'letrec*', 'set!', 'define', 'define-syntax', 'syntax-rules'];

function arity(args: unknown[], n: number, at: string, name: string) {
  if (args.length !== n) fail(at, name + ' expects ' + n + ' operands');
}

/** Names are resolved before any primitive, cell or tail call is lowered. */
export function expand(forms: Datum[]): Core {
  const base: Scope = new Map();
  for (const name of keywords) base.set(name, { kind: 'keyword', name });
  for (const name of primitives.keys()) base.set(name, { kind: 'primitive', name });
  const procedures: Procedure[] = [], bindings: Binding[] = [];
  const active: Procedure[] = [];
  const primitiveCode = new Map<string, number>();
  const introduced: Scope = new Map();
  let generation = 0;

  const lookup = (env: Scope, id: Atom) => env.get(id.key) ?? introduced.get(id.key);
  function head(env: Scope, d: Datum | undefined) {
    return d && 'text' in d ? lookup(env, d) : undefined;
  }
  function key(env: Scope, d: Datum | undefined, name: string) {
    const entry = head(env, d);
    return entry?.kind === 'keyword' && entry.name === name;
  }

  function bind(env: Scope, id: Atom, cell: boolean): Binding {
    const binding = { id: bindings.length, name: id.text, at: id.at, owner: active.at(-1)?.id ?? -1, cell };
    bindings.push(binding);
    env.set(id.key, { kind: 'variable', binding });
    return binding;
  }

  function use(binding: Binding) {
    // Relay through intermediate procedures even when only the innermost one reads it.
    for (let i = active.length - 1; i >= 0 && active[i].id !== binding.owner; --i)
      active[i].free.add(binding);
    return binding;
  }

  function names(ds: Datum[]): Atom[] {
    const seen = new Set<string>();
    return ds.map(d => {
      const id = identifier(d);
      if (seen.has(id.key)) fail(id.at, 'duplicate binding ' + id.text);
      seen.add(id.key);
      return id;
    });
  }

  // One flat positional rule. Pattern syntax retains the caller's keys. Each
  // invocation introduces fresh keys for the template and remembers their
  // definition-site entries, overridden by binders with the same fresh key.
  function transformer(d: Datum, env: Scope): Entry {
    const spec = list(d);
    if (spec.length !== 3 || !key(env, spec[0], 'syntax-rules') || list(spec[1]).length)
      fail(d.at, 'expected one syntax-rules clause with no literals');
    const rule = list(spec[2]);
    arity(rule, 2, d.at, 'syntax rule');
    const pattern = list(rule[0]);
    if (!pattern.length) fail(d.at, 'expected a macro pattern');
    identifier(pattern[0]);
    const vars = names(pattern.slice(1));
    const definition = new Map(env);
    return { kind: 'macro', expand(args, at) {
      arity(args, vars.length, at, 'macro');
      const actuals = new Map(vars.map((id, i) => [id.key, args[i]]));
      const prefix = ++generation + ':';
      function substitute(t: Datum): Datum {
        if ('items' in t) return { items: t.items.map(substitute), at };
        const arg = actuals.get(t.key);
        if (arg) return arg;
        const key = prefix + t.key, entry = lookup(definition, t);
        if (entry) introduced.set(key, entry);
        return { text: t.text, key, at };
      }
      return substitute(rule[1]);
    }};
  }

  function procedure(name: string, at: string, params: Atom[], env: Scope, build: (inner: Scope) => Expr): Expr {
    const fn: Procedure = {
      id: procedures.length, name, at, params: [], free: new Set(), body: { kind: 'literal', value: false, at },
    };
    procedures.push(fn);
    active.push(fn);
    const inner = new Map(env);
    fn.params = params.map(id => bind(inner, id, false));
    fn.body = build(inner);
    active.pop();
    return { kind: 'lambda', code: fn.id, at };
  }

  function primitiveValue(name: string, at: string): Expr {
    const known = primitiveCode.get(name);
    if (known !== undefined) return { kind: 'lambda', code: known, at };
    const params = Array.from({ length: primitives.get(name)! }, (_, i) => ({ text: 'arg' + i, key: 'arg' + i, at }));
    const fn = procedure(name, at, params, base, inner => ({
      kind: 'primitive', name, at, args: params.map(p => expression(p, inner)),
    }));
    if (fn.kind === 'lambda') primitiveCode.set(name, fn.code);
    return fn;
  }

  function sequence(ds: Datum[], env: Scope, at: string): Expr {
    if (!ds.length) fail(at, 'expected a body expression');
    const items = ds.map(d => expression(d, env));
    return items.length === 1 ? items[0] : { kind: 'begin', items, at };
  }

  // Leading definitions share one scope. Initialize left-to-right only after
  // establishing every location, so mutual references denote the same cells.
  function body(ds: Datum[], outer: Scope, at: string): Expr {
    const env = new Map(outer);
    const definitions: { id: Atom; parts: Datum[]; binding: Binding }[] = [];
    const seen = new Set<string>();
    let i = 0;
    for (; i < ds.length; i++) {
      const d = ds[i];
      if (!('items' in d)) break;
      const [op, target, ...rest] = d.items;
      const syntax = key(env, op, 'define-syntax');
      if (!syntax && !key(env, op, 'define')) break;
      if (!target || !rest.length) fail(d.at, 'incomplete definition');
      const parts = 'items' in target ? target.items : [target];
      if (!parts.length) fail(d.at, 'missing definition name');
      const id = identifier(parts[0]);
      if (seen.has(id.key)) fail(id.at, 'duplicate binding ' + id.text);
      seen.add(id.key);
      if (syntax) {
        identifier(target);
        arity(rest, 1, d.at, 'define-syntax');
        env.set(id.key, transformer(rest[0], env));
      } else definitions.push({ id, parts: [target, ...rest], binding: bind(env, id, true) });
    }
    const inits = definitions.map(({ id, binding, parts: [target, ...rest] }) => {
      if ('items' in target) return { binding, value: procedure(id.text, id.at, names(target.items.slice(1)), env,
        inner => body(rest, inner, id.at)) };
      arity(rest, 1, id.at, 'define');
      return { binding, value: expression(rest[0], env) };
    });
    const result = sequence(ds.slice(i), env, at);
    return inits.length ? { kind: 'let', recursive: true, inits, body: result, at } : result;
  }

  function letForm(kind: string, args: Datum[], env: Scope, at: string): Expr {
    if (!args.length) fail(at, 'missing bindings');
    const named = kind === 'let' && 'text' in args[0] ? identifier(args[0]) : undefined;
    const [group, ...rest] = args.slice(named ? 1 : 0);
    if (!group) fail(at, 'missing bindings');
    const pairs = list(group).map(d => {
      const pair = list(d);
      arity(pair, 2, d.at, 'binding');
      return pair;
    });
    const ids = pairs.map(p => identifier(p[0]));
    if (kind !== 'let*') names(ids);
    const inner = new Map(env);
    if (named) {
      const binding = bind(inner, named, true);
      const fn = procedure(named.text, at, ids, inner, scope => body(rest, scope, at));
      // Named-let initializers see the outer environment.
      const operator: Expr = { kind: 'let', recursive: true, inits: [{ binding, value: fn }],
        body: { kind: 'get', binding, at }, at };
      return { kind: 'call', operator, args: pairs.map(p => expression(p[1], env)), at };
    }
    const recursive = kind === 'letrec*';
    const slots = recursive ? ids.map(id => bind(inner, id, true)) : [];
    const inits: Initializer[] = pairs.map((pair, i) => {
      const value = expression(pair[1], kind === 'let' ? env : inner);
      return { value, binding: recursive ? slots[i] : bind(inner, ids[i], false) };
    });
    return { kind: 'let', recursive, inits, body: body(rest, inner, at), at };
  }

  function expression(d: Datum, env: Scope): Expr {
    const { at } = d;
    if ('text' in d) {
      if (/^[+-]?\d+$/.test(d.text)) {
        const value = Number(d.text);
        if ((value | 0) !== value) fail(at, 'integer outside signed 32-bit range');
        return { kind: 'literal', value, at };
      }
      if (/^#(t(rue)?|f(alse)?)$/i.test(d.text)) return { kind: 'literal', value: /^#t/i.test(d.text), at };
      const entry = lookup(env, identifier(d));
      if (entry?.kind === 'variable') return { kind: 'get', binding: use(entry.binding), at };
      if (entry?.kind === 'primitive') return primitiveValue(entry.name, at);
      return fail(at, (entry ? 'expected a value, found ' : 'unbound identifier ') + d.text);
    }
    const [operator, ...args] = d.items;
    if (!operator) fail(at, 'empty application');
    const entry = head(env, operator);
    if (entry?.kind === 'macro') return expression(entry.expand(args, at), env);
    if (entry?.kind === 'primitive') {
      arity(args, primitives.get(entry.name)!, at, entry.name);
      return { kind: 'primitive', name: entry.name, args: args.map(a => expression(a, env)), at };
    }
    if (entry?.kind !== 'keyword')
      return { kind: 'call', operator: expression(operator, env), args: args.map(a => expression(a, env)), at };
    switch (entry.name) {
      case 'if':
        arity(args, 3, at, 'if');
        return { kind: 'if', test: expression(args[0], env), yes: expression(args[1], env), no: expression(args[2], env), at };
      case 'begin': return sequence(args, env, at);
      case 'lambda':
        if (!args.length) fail(at, 'expected lambda parameters');
        return procedure('lambda', at, names(list(args[0])), env, inner => body(args.slice(1), inner, at));
      case 'let': case 'let*': case 'letrec*': return letForm(entry.name, args, env, at);
      case 'set!': {
        arity(args, 2, at, 'set!');
        const id = identifier(args[0]), target = lookup(env, id);
        if (target?.kind !== 'variable') fail(id.at, 'expected a variable ' + id.text);
        target.binding.cell = true;
        return { kind: 'set', binding: use(target.binding), value: expression(args[1], env), at };
      }
      default: return fail(at, 'misplaced ' + entry.name);
    }
  }

  let input = forms;
  if (forms[0] && 'items' in forms[0] && 'text' in (forms[0].items[0] ?? {}) &&
      (forms[0].items[0] as Atom).text === 'import') {
    const imports = forms[0].items.slice(1);
    arity(imports, 1, forms[0].at, 'import');
    const library = list(imports[0]).map(id => identifier(id).text);
    if (library.join(' ') !== 'scheme base') fail(imports[0].at, 'expected (scheme base)');
    input = forms.slice(1);
  }
  return { main: body(input, base, forms[0]?.at ?? '<input>:1:1'), procedures, bindings };
}

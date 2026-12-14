import { continuations } from './continuations.ts';
import { limbs, wide } from './integers.ts';
import { rewrite } from './derived.ts';
import { rules } from './syntax.ts';
import { fail, identifier, list, read } from './reader.ts';
import type { Atom, Datum } from './reader.ts';
import { library, indexArithmetic, numberPrinter } from './library.ts';
import { constants } from './data.ts';
import { primitives } from './core.ts';
import type { Binding, Core, Expr, Initializer, Procedure } from './core.ts';

type Entry = { kind: 'machine'; name: string } | { kind: 'keyword' | 'primitive' | 'library'; name: string }
  | { kind: 'variable'; binding: Binding }
  | { kind: 'macro'; expand: (operands: Datum[], at: string, useSite: Scope) => Datum };
type Scope = Map<string, Entry>;
const keywords = ['quasiquote', 'unquote', 'unquote-splicing', 'delay', 'delay-force', 'eval', 'environment', 'null-environment', 'when', 'unless', 'cons-stream', 'quote', 'cond', 'else', '=>', 'and', 'or', 'letrec', 'if', 'begin', 'lambda', 'let', 'let*', 'letrec*', 'set!', 'define', 'define-syntax', 'let-syntax', 'letrec-syntax', 'syntax-rules'];

const minimum = new Map([['string-append', 0], ['apply', 1], ['+', 0], ['*', 0], ['-', 1], ['/', 1], ['list', 0],
  ['min', 1], ['max', 1], ['=', 2], ['<', 2], ['<=', 2], ['>', 2], ['>=', 2]]);

function arity(args: unknown[], n: number, at: string, name: string) {
  if (args.length !== n) fail(at, name + ' expects ' + n + ' operands');
}

/** Names are resolved before any primitive, cell or tail call is lowered. */
export function expand(forms: Datum[], modules: ReadonlyMap<string, string> = new Map()): Core {
  const base: Scope = new Map();
  for (const name of keywords) base.set(name, { kind: 'keyword', name });
  for (const name of primitives.keys()) if (!name.startsWith('%')) base.set(name, { kind: 'primitive', name });
  for (const name of library.keys()) if (!name.startsWith('#') && !name.startsWith('%')) base.set(name, { kind: 'library', name });
  const data = constants(derived);
  const requested = new Map<string, Binding>();
  const procedures: Procedure[] = [], bindings: Binding[] = [];
  const active: Procedure[] = [];
  const usedPrimitives = new Set<string>();
  const primitiveCode = new Map<string, number>();
  const introduced: Scope = new Map();
  let generation = 0;

  // A macro may introduce a definition before the scan reaches a sibling
  // it refers to. Follow the definition scope when the reference is used.
  const origins = new Map<string, { scope: Scope; id: Atom }>();
  function lookup(env: Scope, id: Atom): Entry | undefined {
    const local = env.get(id.key) ?? introduced.get(id.key);
    if (local) return local;
    const origin = origins.get(id.key);
    return origin && lookup(origin.scope, origin.id);
  }
  function head(env: Scope, d: Datum | undefined) {
    return d && 'text' in d ? lookup(env, d) : undefined;
  }
  function key(env: Scope, d: Datum | undefined, name: string) {
    const entry = head(env, d);
    return entry?.kind === 'keyword' && entry.name === name;
  }

  function bind(env: Scope, id: Atom, cell: boolean, owner = active.at(-1)?.id ?? -1): Binding {
    const binding = { id: bindings.length, name: id.text, at: id.at, owner, cell };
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

  // Keep the lexical scope itself so recursive syntax and later definitions
  // in the same body are visible when the transformer is invoked.
  function transformer(d: Datum, definition: Scope): Entry {
    const spec = list(d);
    if (!key(definition, spec[0], 'syntax-rules')) fail(d.at, 'expected syntax-rules');
    const apply = rules(spec);
    return { kind: 'macro', expand(args, at, useSite) {
      const prefix = ++generation + ':';
      return apply(args, at, (a, b) => a.text === b.text && lookup(definition, a) === lookup(useSite, b), t => {
        const key = prefix + t.key;
        origins.set(key, { scope: definition, id: t });
        return { text: t.text, key, at };
      });
    }};
  }

  function procedure(name: string, at: string, params: Atom[], env: Scope, build: (inner: Scope) => Expr, rest?: Atom): Expr {
    const fn: Procedure = {
      id: procedures.length, name, at, params: [], free: new Set(), body: { kind: 'literal', value: false, at },
    };
    procedures.push(fn);
    active.push(fn);
    const inner = new Map(env);
    fn.params = params.map(id => bind(inner, id, false));
    if (rest) fn.rest = bind(inner, rest, false);
    fn.body = build(inner);
    active.pop();
    return { kind: 'lambda', code: fn.id, at };
  }

  function lambda(name: string, at: string, params: Datum, forms: Datum[], env: Scope) {
    const build = (inner: Scope) => body(forms, inner, at);
    if ('text' in params) return procedure(name, at, [], env, build, identifier(params));
    const dot = params.items.findIndex(x => 'text' in x && x.text === '.');
    if (dot < 0) return procedure(name, at, names(params.items), env, build);
    if (dot !== params.items.length - 2) fail(at, 'expected one rest parameter');
    const ids = names([...params.items.slice(0, dot), params.items[dot + 1]]);
    const rest = ids.pop();
    return procedure(name, at, ids, env, build, rest);
  }

  function derived(name: string, at: string): Expr {
    if (!requested.has(name)) requested.set(name, bind(new Map(), { at, key: name, text: name }, true, -1));
    return { kind: 'get', binding: use(requested.get(name)!), at };
  }

  function delay(d: Datum, env: Scope, chain = false): Expr {
    const at = d.at;
    const thunk = procedure('delay', at, [], env, inner => expression(d, inner));
    return { kind: 'call', operator: derived(chain ? '#delay-force' : '#promise', at), args: [thunk], at };
  }

  function primitiveValue(name: string, at: string): Expr {
    usedPrimitives.add(name);
    if (library.has('#' + name)) return derived('#' + name, at);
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
    ds = ds.slice();
    let i = 0;
    while (i < ds.length) {
      const d = ds[i];
      if (!('items' in d)) break;
      if (d.vector) break;
      const [op, target, ...rest] = d.items;
      const entry = head(env, op);
      if (entry?.kind === 'macro') {
        ds[i] = entry.expand(d.items.slice(1), d.at, env);
        continue;
      }
      if (key(env, op, 'begin')) {
        ds.splice(i, 1, ...d.items.slice(1));
        continue;
      }
      const syntax = key(env, op, 'define-syntax');
      if (!syntax && !key(env, op, 'define')) break;
      i++;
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
      if ('items' in target) return { binding, value: lambda(id.text, id.at,
        { items: target.items.slice(1), at: target.at }, rest, env) };
      arity(rest, 1, id.at, 'define');
      return { binding, value: expression(rest[0], env) };
    });
    const rest = ds.slice(i);
    // A program may interleave expressions and groups of definitions.
    const split = active.length ? -1 : rest.findIndex((d, j) => j > 0 && 'items' in d && !d.vector &&
      ['begin', 'define', 'define-syntax', 'define-record-type', 'define-values'].some(k => head(env, d.items[0]) === base.get(k)));
    const result: Expr = split < 0 ? sequence(rest, env, at) : { kind: 'begin', at,
      items: [sequence(rest.slice(0, split), env, at), body(rest.slice(split), env, at)] };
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
      const operator: Expr = { kind: 'get', binding, at };
      return { kind: 'let', recursive: true, inits: [{ binding, value: fn }], at,
        body: { kind: 'call', operator, args: pairs.map(p => expression(p[1], env)), at } };
    }
    const recursive = kind === 'letrec*' || kind === 'letrec';
    const slots = recursive ? ids.map(id => bind(inner, id, true)) : [];
    const inits: Initializer[] = pairs.map((pair, i) => {
      const value = expression(pair[1], kind === 'let' ? env : inner);
      return { value, binding: recursive ? slots[i] : bind(inner, ids[i], false) };
    });
    return { kind: 'let', recursive, inits, body: body(rest, inner, at), at };
  }

  function conditional(kind: string, args: Datum[], env: Scope, at: string): Expr {
    if (!args.length) return { kind: 'literal', value: kind === 'and', at };
    if (kind !== 'cond' && args.length === 1) return expression(args[0], env);
    const [first, ...rest] = args;
    const [test, ...forms] = kind === 'cond' ? list(first) : [first];
    if (!test) fail(first.at, 'expected a cond clause');
    if (kind === 'cond' && key(env, test, 'else')) {
      if (rest.length) fail(first.at, 'else must be last');
      return sequence(forms, env, first.at);
    }
    const value = expression(test, env);
    const binding = bind(new Map(), { text: kind, key: kind, at }, false);
    const ref: Expr = { kind: 'get', binding, at };
    const next = conditional(kind, rest, env, at);
    let yes: Expr = kind === 'and' ? next : ref;
    if (forms.length) {
      if (key(env, forms[0], '=>')) {
        arity(forms, 2, first.at, 'cond =>');
        yes = { kind: 'call', operator: expression(forms[1], env), args: [ref], at: first.at };
      } else yes = sequence(forms, env, first.at);
    }
    return { kind: 'let', recursive: false, inits: [{ binding, value }], at,
      body: { kind: 'if', test: ref, yes, no: kind === 'and' ? ref : next, at } };
  }

  // Quoted eval operands are compiled with a fresh lexical scope but
  // share this module's code table, arena and procedure representation.
  function evaluation(args: Datum[], env: Scope, at: string): Expr {
    arity(args, 2, at, 'eval');
    const quoted = list(args[0]), [op, ...specs] = list(args[1]);
    if (!key(env, quoted[0], 'quote') || quoted.length !== 2) fail(at, 'expected a quoted eval operand');
    const scope: Scope = new Map();
    const syntax = () => {
      for (const [id, entry] of base)
        if (entry.kind === 'keyword' || entry.kind === 'macro') scope.set(id, entry);
    };
    if (key(env, op, 'null-environment')) {
      if (specs.length !== 1 || !('text' in specs[0]) || specs[0].text !== '5') fail(at, 'expected version 5');
      syntax();
    } else if (key(env, op, 'environment')) {
      for (const spec of specs) {
        const [quote, module] = list(spec);
        if (!key(env, quote, 'quote')) fail(at, 'expected a quoted library name');
        const name = list(module).map(id => identifier(id).text).join(' ');
        if (name === 'scheme base') {
          syntax();
          for (const [id, entry] of base) if (!inexact.has(id) && !extensionNames.has(id)) scope.set(id, entry);
        } else if (name === 'scheme inexact') {
          for (const id of inexact) scope.set(id, base.get(id)!);
        } else fail(at, 'unsupported evaluation environment ' + name);
      }
    } else fail(at, 'expected an evaluation environment');
    return expression(quoted[1], scope);
  }

  function expression(d: Datum, env: Scope): Expr {
    const { at } = d;
    if ('text' in d) {
      const literal = data.literal(d);
      if (literal) return literal;
      const entry = lookup(env, identifier(d));
      if (entry?.kind === 'library') return derived(entry.name, at);
      if (entry?.kind === 'variable') return { kind: 'get', binding: use(entry.binding), at };
      if (entry?.kind === 'primitive' && wide.has(entry.name) && !library.has('#' + entry.name))
        return derived('%wide-' + entry.name, at);
      if (entry?.kind === 'primitive' || entry?.kind === 'machine') return primitiveValue(entry.name, at);
      return fail(at, (entry ? 'expected a value, found ' : 'unbound identifier ') + d.text);
    }
    if (d.vector) return data.quote(d);
    const [operator, ...args] = d.items;
    if (!operator) fail(at, 'empty application');
    const entry = head(env, operator);
    if (entry?.kind === 'macro') return expression(entry.expand(args, at, env), env);
    if (entry?.kind === 'primitive' || entry?.kind === 'machine') {
      usedPrimitives.add(entry.name);
      const min = minimum.get(entry.name);
      if (min === undefined) arity(args, primitives.get(entry.name)!, at, entry.name);
      else if (args.length < min) fail(at, entry.name + ' expects at least ' + min + ' operands');
      if (entry.kind === 'primitive' && wide.has(entry.name)) {
        const operands = args.map(a => expression(a, env));
        if (operands.length === 1 && (entry.name === '-' || entry.name === '/'))
          operands.unshift({ kind: 'literal', value: entry.name === '-' ? 0 : 1, at });
        const proc = operands.length === primitives.get(entry.name) ? '%wide-' + entry.name : '#' + entry.name;
        const small = operands.length === 2 && ['+', '-', '*', '/', '=', '<', '<=', '>', '>='].includes(entry.name)
          ? entry.name : undefined;
        return { kind: 'call', operator: derived(proc, at), args: operands, small, at };
      }
      if (entry.name === 'apply') {
        if (args.length === 1) return { kind: 'call', operator: derived('%missing-list', at),
          args: [expression(args[0], env)], at };
        const actuals = args.slice(1).map(d => expression(d, env));
        // The called procedure can mutate its rest binding. Never expose
        // the caller's list spine as a fresh rest list.
        const tail = actuals.pop()!;
        actuals.push({ kind: 'call', operator: derived('%apply-tail', at), args: [tail], at });
        return { kind: 'call', spread: true, operator: expression(args[0], env), args: actuals, at };
      }
      return { kind: 'primitive', name: entry.name, args: args.map(a => expression(a, env)), at };
    }
    if (entry?.kind !== 'keyword')
      return { kind: 'call', operator: expression(operator, env), args: args.map(a => expression(a, env)), at };
    switch (entry.name) {
      case 'let-syntax': case 'letrec-syntax': {
        if (!args.length) fail(at, 'expected syntax bindings');
        const inner = new Map(env);
        for (const pair of list(args[0])) {
          const spec = list(pair);
          arity(spec, 2, pair.at, 'syntax binding');
          inner.set(identifier(spec[0]).key, transformer(spec[1], entry.name === 'let-syntax' ? env : inner));
        }
        return body(args.slice(1), inner, at);
      }
      case 'delay': case 'delay-force':
        arity(args, 1, at, entry.name); return delay(args[0], env, entry.name === 'delay-force');
      case 'cons-stream':
        arity(args, 2, at, 'cons-stream');
        return { kind: 'primitive', name: 'cons', args: [expression(args[0], env), delay(args[1], env)], at };
      case 'quasiquote':
        arity(args, 1, at, 'quasiquote');
        return data.template(args[0], 1, d => expression(d, env), loc => derived('append', loc));
      case 'quote': arity(args, 1, at, 'quote'); return data.quote(args[0]);
      case 'and': case 'or': case 'cond': return conditional(entry.name, args, env, at);
      case 'eval': return evaluation(args, env, at);
      case 'when': case 'unless': {
        const test = expression(args[0], env), effect = sequence(args.slice(1), env, at);
        const nothing: Expr = { kind: 'literal', value: false, at };
        return entry.name === 'when' ? { kind: 'if', test, yes: effect, no: nothing, at }
          : { kind: 'if', test, yes: nothing, no: effect, at };
      }
      case 'if':
        if (args.length === 2) args.push({ at, text: '#f', key: '#f' });
        arity(args, 3, at, 'if');
        return { kind: 'if', test: expression(args[0], env), yes: expression(args[1], env), no: expression(args[2], env), at };
      case 'begin': return sequence(args, env, at);
      case 'lambda':
        if (!args.length) fail(at, 'expected lambda parameters');
        return lambda('lambda', at, args[0], args.slice(1), env);
      case 'let': case 'let*': case 'letrec': case 'letrec*': return letForm(entry.name, args, env, at);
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

  // Derived syntax shares the same lexical-key discipline as syntax-rules.
  for (const name of ['case', 'do', 'case-lambda', 'let-values', 'let*-values', 'define-values', 'define-record-type', 'parameterize', 'guard']) {
    base.set(name, { kind: 'macro', expand(args, at, scope) {
      const prefix = ++generation + ':';
      return rewrite(name, args, at, text => {
        const k = prefix + text;
        const entry = base.get(text);
        if (entry) introduced.set(k, entry);
        else if (text.startsWith('%') && library.has(text)) introduced.set(k, { kind: 'library', name: text });
        else if (text.startsWith('%') && primitives.has(text)) introduced.set(k, { kind: 'primitive', name: text });
        return { at, text, key: k };
      }, (d, keyword) => key(scope, d, keyword));
    }});
  }

  const inexact = new Set(['acos', 'asin', 'atan', 'cos', 'exp', 'finite?', 'infinite?', 'log', 'nan?', 'sin', 'sqrt', 'tan']);
  const extensionNames = new Set(['eval', 'environment', 'null-environment', 'observe!', 'observe-condition!',
    'make-polar', 'make-rectangular', 'real-part', 'imag-part', 'angle', 'magnitude', 'read', 'write', 'display']);
  const standard = new Set(['base', 'char', 'lazy', 'inexact', 'complex', 'time', 'file', 'read', 'write',
    'eval', 'process-context', 'case-lambda', 'r5rs', 'cxr']);
  const prelude: Datum[] = [];
  const imported = new Set<string>();
  function imports(ds: Datum[]) {
    const first = ds[0];
    if (!first || !('items' in first) || headName(first.items[0]) !== 'import') return ds;
    for (const spec of first.items.slice(1)) {
      const module = list(spec).map(id => identifier(id).text).join(' ');
      if (imported.has(module)) continue;
      imported.add(module);
      if (module === 'ctk observe') {
        base.set('observe!', { kind: 'primitive', name: '%observe' });
        base.set('observe-condition!', { kind: 'primitive', name: '%observe-condition' });
      } else if (modules.has(module)) prelude.push(...imports(read(modules.get(module)!, module)));
      else if (!module.startsWith('scheme ') || !standard.has(module.slice(7)))
        fail(spec.at, 'expected (scheme base) or another supported library');
    }
    return ds.slice(1);
  }
  function headName(d: Datum | undefined) { return d && 'text' in d ? d.text : ''; }
  const formsAfterImports = imports(forms);
  const input = [...prelude, ...formsAfterImports];
  const at = forms[0]?.at ?? '<input>:1:1';
  const result = body(input, base, at);
  // A closed program with no source of inexact values can format integer
  // labels on freestanding targets without importing a decimal printer.
  const producesReal = new Set(['inexact', 'sqrt', 'angle', 'magnitude', 'make-polar', 'log', 'atan',
    'exp', 'sin', 'cos', 'tan', 'acos', 'asin', 'read', 'eval', 'string->number', 'current-second']);
  const mayFloat = data.hasReal() || [...requested.keys(), ...usedPrimitives].some(name =>
    producesReal.has(name.replace(/^%wide-/, '')));
  const inits: Initializer[] = [];
  // Expansion of a requested procedure may request others, including itself.
  const internal = new Map(base);
  for (const name of library.keys()) if (name.startsWith('%')) internal.set(name, { kind: 'library', name });
  for (const name of primitives.keys()) if (name.startsWith('%')) internal.set(name, { kind: 'primitive', name });
  const machine = new Map(internal);
  for (const name of wide.keys()) machine.set(name, { kind: 'machine', name });
  for (const [name, binding] of requested) {
    const source = name === 'number->string' ? numberPrinter(mayFloat) : library.get(name)!;
    const value = expression(read(source, 'scheme/base/' + name)[0], limbs.has(name) || indexArithmetic.has(name) ? machine : internal);
    if (value.kind === 'lambda') procedures[value.code].name = name;
    inits.push({ binding, value });
  }
  const main: Expr = inits.length ? { kind: 'let', recursive: true, inits, body: result, at } : result;
  return continuations({ main, procedures, bindings, usedPrimitives, texts: data.texts });
}

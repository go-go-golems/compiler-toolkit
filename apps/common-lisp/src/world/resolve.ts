import { text } from './array-text.ts';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { World } from './world.ts';
import type { Word } from './heap.ts';
import { retainGenerated, type Occurrence as Form } from './reader.ts';
import type { Binding, Context, CoreProgram, Expr, Init, Lambda, Params } from './core.ts';
import { Expansion } from './expand.ts';
import type { ExpansionContext } from './expand.ts';
import { Environment, declarations, situations } from './environment.ts';
import type { Declarations } from './environment.ts';
import { functionName, occurrence, Syntax } from './syntax.ts';
import { analyze } from './analyze.ts';

type Forms = readonly Form[];
type Scope = {
  owner: number;
  env: Environment;
  vars: Map<Word, number | undefined>;
  functions: Map<Word, number>;
  blocks: Map<Word, number>;
  tags: Map<string, { id: number; index: number }>;
};

function fail(form: Form, reason: string): never {
  throw new Error(form.file + ':' + form.start + ': ' + reason);
}

function params(): Params {
  return { required: [], optional: [], allowOtherKeys: false, aux: [] };
}

// Every occurrence carries a heap value as well as a source range. Only syntax
// traversal needs the children. In particular, never descend into quoted data.
function resolve(world: World, syntax: Form, { expansion, env, examined, initialize }: ExpansionContext): CoreProgram {
  const builder = expansion.syntax;
  const { heap, nil } = world;
  const bindings: Binding[] = [];
  const lambdas: Lambda[] = [];
  const cl = world.package('COMMON-LISP');
  const readerSyntax = world.package('CTK');
  const isSymbol = (f: Form) => heap.kind(f.value) === 'symbol';
  function standard(f: Form): string | undefined {
    if (!isSymbol(f)) return;
    const s = world.symbol(f.value);
    if (s.home === cl) return s.name;
  }
  function symbol(f: Form): Word {
    if (!isSymbol(f)) fail(f, 'expected a symbol');
    return f.value;
  }
  function variable(f: Form) {
    const name = symbol(f);
    if (world.symbol(name).value.constant) fail(f, 'expected a variable');
    return name;
  }
  function list(f: Form): Forms {
    if (f.value === nil) return [];
    if (heap.kind(f.value) !== 'pair' || f.tail || !f.children.length) fail(f, 'expected list syntax');
    return f.children;
  }
  function arity(f: Form, args: Forms, min: number, max = min) {
    if (args.length < min || args.length > max) fail(f, 'wrong number of operands');
  }
  function at({ file, start, end }: Form, context: Context) {
    return { span: { file, start, end }, context };
  }
  function literal(f: Form, context: Context, value = nil): Expr {
    return { ...at(f, context), tag: 'literal', value };
  }
  function bind(s: Scope, name: Word, kind: Binding['kind']) {
    return bindings.push({ name, kind, owner: s.owner, assigned: false, captured: false }) - 1;
  }
  function declare(s: Scope, f: Form, specials: Set<Word>) {
    const name = variable(f);
    const special = specials.has(name) || world.symbol(name).special;
    const id = bind(s, name, special ? 'special' : 'lexical');
    s.vars.set(name, special ? undefined : id);
    s.env.variables.set(name, undefined);
    return id;
  }
  function read(f: Form, s: Scope, context: Context, fn = false): Expr {
    const name = fn ? functionName(world, f.value) : symbol(f);
    const id = (fn ? s.functions : s.vars).get(name);
    return id === undefined
      ? { ...at(f, context), tag: fn ? 'function' : 'global', name }
      : { ...at(f, context), tag: 'read', id };
  }
  function seq(f: Form, forms: Forms, s: Scope, context: Context): Expr {
    if (!forms.length) return literal(f, context);
    if (forms.length === 1) return expression(forms[0], s, context);
    return { ...at(f, context), tag: 'seq',
      forms: forms.map((x, i) => expression(x, s, i === forms.length - 1 ? context : 'discard')) };
  }
  // A bound special declaration applies to its binding, including subsequent
  // initializers. A free one starts in the body, after the bindings.
  function bodyScope(s: Scope, info: Declarations): Scope {
    const vars = new Map(s.vars);
    for (const name of info.specials) vars.set(name, undefined);
    return { ...s, vars, env: s.env.body(info) };
  }
  function block(f: Form, name: Word, forms: Forms, s: Scope, context: Context): Expr {
    const id = bind(s, name, 'exit');
    const blocks = new Map(s.blocks).set(name, id);
    return { ...at(f, context), tag: 'block', id, body: seq(f, forms, { ...s, blocks }, context) };
  }

  function parameters(f: Form, s: Scope, specials: Set<Word>): Params {
    const p = params();
    const entries = list(f);
    const seen = new Set<Word>();
    function param(form: Form) {
      if (seen.has(form.value)) fail(form, 'duplicate lambda variable');
      seen.add(form.value);
      return declare(s, form, specials);
    }
    let i = 0;
    function marker() {
      const op = i < entries.length ? standard(entries[i]) : undefined;
      return op?.startsWith('&') ? op : undefined;
    }
    function take(op: string) {
      if (marker() !== op) return false;
      i++;
      return true;
    }
    function group(fn: (x: Form) => void) {
      while (i < entries.length && !marker()) fn(entries[i++]);
    }
    function entry(x: Form, kind: 'optional' | 'key' | 'aux') {
      const spec = isSymbol(x) ? [x] : list(x);
      arity(x, spec, 1, kind === 'aux' ? 2 : 3);
      let [v, d, supplied] = spec;
      let keyword: Word | undefined;
      if (kind === 'key') {
        if (isSymbol(v)) keyword = world.keyword(world.symbol(v.value).name);
        else {
          const pair = list(v);
          arity(v, pair, 2);
          keyword = symbol(pair[0]);
          v = pair[1];
        }
      }
      const init = d ? expression(d, s, 'one') : literal(x, 'one');
      const id = param(v);
      const item = { id, init, supplied: supplied ? param(supplied) : undefined };
      if (keyword !== undefined) p.keys!.push({ ...item, keyword });
      else if (kind === 'optional') p.optional.push(item);
      else p.aux.push({ id, init });
    }
    group(x => p.required.push(param(x)));
    if (take('&OPTIONAL')) group(x => entry(x, 'optional'));
    if (take('&REST')) {
      if (i >= entries.length || marker()) fail(f, 'expected a rest variable');
      p.rest = param(entries[i++]);
    }
    if (take('&KEY')) {
      p.keys = [];
      group(x => entry(x, 'key'));
      p.allowOtherKeys = take('&ALLOW-OTHER-KEYS');
    }
    if (take('&AUX')) group(x => entry(x, 'aux'));
    if (i < entries.length) fail(entries[i], 'misplaced lambda-list argument');
    return p;
  }

  function lambda(f: Form, args: Forms, s: Scope, name?: Word): number {
    if (!args.length) fail(f, 'expected a lambda list');
    const owner = lambdas.length;
    const locals = { ...s, owner, vars: new Map(s.vars), env: new Environment(s.env) };
    const info = declarations(builder, args.slice(1), true);
    const { specials, forms } = info;
    // Reserve the owner before resolving nested functions in defaults.
    lambdas.length++;
    const params = parameters(args[0], locals, specials);
    const inner = bodyScope(locals, info);
    const body = name === undefined ? seq(f, forms, inner, 'all') : block(f, world.symbol(name).accessor ?? name, forms, inner, 'all');
    const doc = info.doc === undefined ? undefined : text(heap, info.doc);
    lambdas[owner] = { params, body, name, doc, captures: [] };
    return owner;
  }
  function fn(f: Form, s: Scope, context: Context): Expr {
    if (isSymbol(f)) return read(f, s, context, true);
    const [head, ...args] = list(f);
    if (head && standard(head) === 'SETF') return read(f, s, context, true);
    if (!head || standard(head) !== 'LAMBDA') fail(f, 'expected a function name or lambda');
    return { ...at(f, context), tag: 'lambda', id: lambda(f, args, s) };
  }
  function local(f: Form, op: string, args: Forms, s: Scope, context: Context): Expr {
    if (!args.length) fail(f, 'expected a binding list');
    const info = declarations(builder, args.slice(1));
    const { specials, forms } = info;
    const sequential = op === 'LET*';
    const recursive = op === 'LABELS';
    const entries = list(args[0]);
    const inner = { ...s, vars: new Map(s.vars), functions: new Map(s.functions), env: new Environment(s.env) };
    let bindings: Init[];
    if (op === 'FLET' || recursive) {
      const defs = entries.map(x => {
        const [v, ...args] = list(x);
        if (!v) fail(x, 'expected a function name');
        const name = functionName(world, v.value);
        inner.env.functions.set(name, undefined);
        const id = bind(s, name, 'function');
        inner.functions.set(name, id);
        return { x, name, id, args };
      });
      bindings = defs.map(({ x, name, id, args }) => ({
        id, init: { ...at(x, 'one'), tag: 'lambda', id: lambda(x, args, recursive ? inner : s, name) },
      }));
    } else {
      bindings = entries.map(x => {
        const spec = isSymbol(x) ? [x] : list(x);
        arity(x, spec, 1, 2);
        const init = spec[1] ? expression(spec[1], sequential ? inner : s, 'one') : literal(x, 'one');
        return { init, id: declare(inner, spec[0], specials) };
      });
    }
    return { ...at(f, context), tag: 'let', bindings, sequential, recursive,
      body: seq(f, forms, bodyScope(inner, info), context) };
  }

  function tagKey(f: Form) {
    switch (heap.kind(f.value)) {
      case 'symbol': return 's' + f.value;
      case 'fixnum': case 'integer': return 'i' + heap.integerValue(f.value);
      default: fail(f, 'expected a tag');
    }
  }
  function tagbody(f: Form, args: Forms, s: Scope, context: Context): Expr {
    const id = bind(s, nil, 'exit');
    const tags = new Map(s.tags);
    const statements: Form[] = [];
    for (const x of args) {
      if (heap.kind(x.value) === 'pair') statements.push(x);
      else tags.set(tagKey(x), { id, index: statements.length });
    }
    const inner = { ...s, tags };
    return { ...at(f, context), tag: 'tagbody', id, forms: statements.map(x => expression(x, inner, 'discard')) };
  }

  function conditional(f: Form, op: string, args: Forms, s: Scope, context: Context): Expr {
    // Build from right to left. A successful OR test (or single-form COND
    // clause) returns its primary value without executing the form twice.
    const base = at(f, context);
    let i = args.length;
    let rest: Expr = op !== 'COND' && i ? expression(args[--i], s, context)
      : literal(f, context, op === 'AND' ? world.t : nil);
    while (i) {
      const clause = args[--i];
      const [test, ...forms] = op === 'COND' ? list(clause) : [clause];
      if (!test) fail(clause, 'expected a test');
      const init = expression(test, s, 'one');
      if (op === 'AND') rest = { ...base, tag: 'if', test: init, then: rest, else: literal(f, context) };
      else if (forms.length) rest = { ...base, tag: 'if', test: init, then: seq(clause, forms, s, context), else: rest };
      else {
        const id = bind(s, nil, 'lexical');
        rest = { ...base, tag: 'let', sequential: false, recursive: false, bindings: [{ id, init }],
          body: { ...base, tag: 'if', test: { ...at(test, 'one'), tag: 'read', id },
            then: { ...at(test, context), tag: 'read', id }, else: rest } };
      }
    }
    return rest;
  }

  function expression(input: Form, s: Scope, context: Context): Expr {
    const f = examined && input === syntax ? input : expansion.head(input, s.env);
    const base = at(f, context);
    if (isSymbol(f)) {
      const cell = world.symbol(f.value).value;
      return cell.constant ? literal(f, context, cell.get()) : read(f, s, context);
    }
    if (heap.kind(f.value) !== 'pair') return literal(f, context, f.value);
    const [head, ...args] = list(f);
    const op = standard(head);
    if (!op && isSymbol(head)) {
      const symbol = world.symbol(head.value);
      if (symbol.home === readerSyntax && ['QUASIQUOTE', 'UNQUOTE', 'UNQUOTE-SPLICING', 'UNQUOTE-NSPLICING'].includes(symbol.name)) {
        fail(f, 'unexpanded reader syntax ' + symbol.name);
      }
    }
    const one = (x: Form) => expression(x, s, 'one');
    const all = (x: Form) => expression(x, s, 'all');
    const check = (min: number, max = min) => arity(f, args, min, max);
    function assign(x: Form, value: Expr, demand: Context): Expr {
      const name = variable(x);
      return { ...at(x, demand), tag: 'set', target: s.vars.get(name) ?? name, value };
    }
    switch (op) {
      case 'QUOTE': check(1); return literal(f, context, args[0].value);
      case 'LOAD-TIME-VALUE': {
        check(1, 2);
        const flag = args[1]?.value ?? nil;
        if (flag !== nil && flag !== world.t) fail(f, 'LOAD-TIME-VALUE expects a literal T or NIL flag');
        if (!initialize) fail(f, 'LOAD-TIME-VALUE requires a compilation session');
        return literal(f, context, initialize(args[0], flag === world.t));
      }
      case 'IF': {
        check(2, 3);
        return { ...base, tag: 'if', test: one(args[0]), then: expression(args[1], s, context),
          else: args[2] ? expression(args[2], s, context) : literal(f, context) };
      }
      case 'AND': case 'OR': case 'COND': return conditional(f, op, args, s, context);
      case 'PROGN': return seq(f, args, s, context);
      case 'PROG1': case 'PROG2': case 'MULTIPLE-VALUE-PROG1': {
        const i = op === 'PROG2' ? 1 : 0;
        check(i + 1, Infinity);
        const keep: Expr = { ...base, tag: 'mvProg1',
          value: op === 'MULTIPLE-VALUE-PROG1' ? all(args[i]) : one(args[i]),
          body: seq(f, args.slice(i + 1), s, 'discard') };
        return i ? { ...base, tag: 'seq', forms: [expression(args[0], s, 'discard'), keep] } : keep;
      }
      case 'LET': case 'LET*': case 'LABELS': case 'FLET': return local(f, op, args, s, context);
      case 'LOCALLY': case 'MACROLET': case 'SYMBOL-MACROLET': {
        const local = op !== 'LOCALLY';
        if (local) check(1, Infinity);
        const env = local ? expansion.scope(op, args[0], s.env) : s.env;
        const info = declarations(builder, local ? args.slice(1) : args);
        return seq(f, info.forms, bodyScope({ ...s, env }, info), context);
      }
      case 'THE': check(2); return expression(args[1], s, context);
      case 'EVAL-WHEN':
        check(1, Infinity);
        return situations(builder, args[0].value).execute ? seq(f, args.slice(1), s, context) : literal(f, context);
      case 'SETQ': {
        if (args.length % 2) fail(f, 'expected variable and value pairs');
        if (!args.length) return literal(f, context);
        const forms: Expr[] = [];
        for (let i = 0; i < args.length; i += 2) {
          const demand = i + 2 === args.length ? context : 'discard';
          const place = args[i];
          if (expansion.symbol(s.env, variable(place)) !== undefined) {
            const form = builder.call('SETF', place.value, args[i + 1].value);
            forms.push(expression(occurrence(world, form, f, args), s, demand));
          } else forms.push(assign(place, one(args[i + 1]), demand));
        }
        return forms.length === 1 ? forms[0] : { ...base, tag: 'seq', forms };
      }
      case 'FUNCTION': check(1); return fn(args[0], s, context);
      case 'LAMBDA': return fn(f, s, context);
      case 'DEFUN': {
        check(2, Infinity);
        const name = functionName(world, args[0].value);
        const id = lambda(f, args.slice(1), s, name);
        if (name === args[0].value) return { ...base, tag: 'defun', name, id };
        return { ...base, tag: 'seq', forms: [
          { ...at(f, 'discard'), tag: 'defun', name, id }, literal(f, context, args[0].value),
        ] };
      }
      case 'DEFVAR': case 'DEFPARAMETER': {
        const always = op === 'DEFPARAMETER';
        check(always ? 2 : 1, 3);
        return { ...base, tag: 'specialDef', name: variable(args[0]), always, init: args[1] && one(args[1]) };
      }
      case 'PROGV':
        check(2, Infinity);
        return { ...base, tag: 'progv', names: one(args[0]), values: one(args[1]),
          body: seq(f, args.slice(2), s, context) };
      case 'VALUES':
        if (s.functions.has(head.value)) break;
        return { ...base, tag: 'values', args: args.map(one) };
      case 'MULTIPLE-VALUE-BIND': {
        check(2, Infinity);
        const info = declarations(builder, args.slice(2));
        const { forms, specials } = info;
        const inner = { ...s, vars: new Map(s.vars), env: new Environment(s.env) };
        const ids = list(args[0]).map(v => declare(inner, v, specials));
        return { ...base, tag: 'mvBind', ids, value: all(args[1]), body: seq(f, forms, bodyScope(inner, info), context) };
      }
      case 'MULTIPLE-VALUE-CALL':
        check(1, Infinity);
        return { ...base, tag: 'mvCall', fn: one(args[0]), args: args.slice(1).map(all) };
      case 'BLOCK':
        check(1, Infinity);
        return block(f, symbol(args[0]), args.slice(1), s, context);
      case 'RETURN-FROM': {
        check(1, 2);
        const id = s.blocks.get(symbol(args[0]));
        if (id === undefined) fail(f, 'unknown block');
        return { ...base, tag: 'return', id, value: args[1] ? all(args[1]) : literal(f, 'all') };
      }
      case 'CATCH':
        check(1, Infinity);
        return { ...base, tag: 'catch', key: one(args[0]), body: seq(f, args.slice(1), s, context) };
      case 'THROW':
        check(2);
        return { ...base, tag: 'throw', key: one(args[0]), value: all(args[1]) };
      case 'UNWIND-PROTECT':
        check(1, Infinity);
        return { ...base, tag: 'protect', value: all(args[0]), cleanup: seq(f, args.slice(1), s, 'discard') };
      case 'TAGBODY': return tagbody(f, args, s, context);
      case 'GO': {
        check(1);
        const target = s.tags.get(tagKey(args[0]));
        if (!target) fail(f, 'unknown tag');
        return { ...base, tag: 'go', ...target };
      }
    }
    return { ...base, tag: 'call', fn: fn(head, s, 'one'), args: args.map(one) };
  }

  lambdas.length++;
  const entry: Scope = { owner: 0, env, vars: new Map(), functions: new Map(), blocks: new Map(), tags: new Map() };
  lambdas[0] = { body: expression(syntax, entry, 'all'), params: params(), captures: [] };
  return { bindings, lambdas };
}

/** One live occurrence, compiled against the declarations in its originating world. */
export function compiler(world: World, syntax: Form, context?: ExpansionContext) {
  const graph = tk.graph('Common Lisp')
    .doc({ summary: 'Resolve one live form and plan its lexical captures.' })
    .node('syntax', () => syntax)
    .node('resolved', ['syntax'], form => context ? resolve(world, form, context) :
      world.heap.scope(keep => resolve(world, form, {
        expansion: new Expansion(new Syntax(world, w => retainGenerated(form, keep(w)))), env: new Environment(),
      })))
    .node('core', ['resolved'], analyze);
  const stages = graph.stages();
  stages.get('syntax').doc({ summary: 'Keep the reader occurrence rooted for the duration of compilation.' });
  stages.get('resolved').output('Resolved bindings').doc({ summary: 'Inspect lexical addresses before capture planning.' });
  stages.get('core').output('Core').doc(({ revision }) => ({
    summary: 'Execute lambda zero with no arguments. Capture IDs index program bindings.',
    detail: revision === undefined ? undefined : 'Closure layout at revision ' + revision,
  }));
  return graph;
}

export function compileForm(world: World, syntax: Form): CoreProgram {
  return compiler(world, syntax).get('core');
}

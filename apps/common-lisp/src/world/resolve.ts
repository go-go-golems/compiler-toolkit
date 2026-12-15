import { tk } from '@go-go-golems/compiler-toolkit';
import type { World } from './world.ts';
import type { Word } from './heap.ts';
import type { Occurrence as Form } from './reader.ts';
import type { Binding, Context, CoreProgram, Expr, Init, Lambda, Params } from './core.ts';
import { analyze } from './analyze.ts';

type Forms = readonly Form[];
type Scope = {
  owner: number;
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
function resolve(world: World, syntax: Form): CoreProgram {
  const { heap, nil } = world;
  const bindings: Binding[] = [];
  const lambdas: Lambda[] = [];
  const cl = world.package('COMMON-LISP');
  const keywords = world.package('KEYWORD');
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
  function constant(name: Word) {
    return name === nil || name === world.t || world.symbol(name).home === keywords;
  }
  function variable(f: Form) {
    const name = symbol(f);
    if (constant(name)) fail(f, 'expected a variable');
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
    return id;
  }
  function read(f: Form, s: Scope, context: Context, fn = false): Expr {
    const name = symbol(f);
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
  function declarations(forms: Forms, docs = false) {
    const specials = new Set<Word>();
    let i = 0;
    while (i < forms.length) {
      const f = forms[i];
      if (docs && i + 1 < forms.length && heap.kind(f.value) === 'string') {
        docs = false;
        i++;
        continue;
      }
      if (!f.children.length || standard(f.children[0]) !== 'DECLARE' || heap.kind(f.value) !== 'pair') break;
      for (const declaration of list(f).slice(1)) {
        const [kind, ...args] = list(declaration);
        switch (kind && standard(kind)) {
          case 'SPECIAL': for (const arg of args) specials.add(variable(arg)); break;
          case 'IGNORE': case 'IGNORABLE': case 'OPTIMIZE': case 'TYPE': case 'INLINE': case 'NOTINLINE': break;
          default: fail(declaration, 'unsupported declaration');
        }
      }
      i++;
    }
    return { specials, forms: forms.slice(i) };
  }
  function bodyScope(s: Scope, specials: Set<Word>): Scope {
    const vars = new Map(s.vars);
    for (const name of specials) vars.set(name, undefined);
    return { ...s, vars };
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
    const locals = { ...s, owner, vars: new Map(s.vars) };
    const { specials, forms } = declarations(args.slice(1), true);
    // Reserve the owner before resolving nested functions in defaults.
    lambdas.length++;
    const params = parameters(args[0], locals, specials);
    const inner = bodyScope(locals, specials);
    const body = name === undefined ? seq(f, forms, inner, 'all') : block(f, name, forms, inner, 'all');
    lambdas[owner] = { params, body, name, captures: [] };
    return owner;
  }
  function fn(f: Form, s: Scope, context: Context): Expr {
    if (isSymbol(f)) return read(f, s, context, true);
    const [head, ...args] = list(f);
    if (!head || standard(head) !== 'LAMBDA') fail(f, 'expected a function name or lambda');
    return { ...at(f, context), tag: 'lambda', id: lambda(f, args, s) };
  }
  function local(f: Form, op: string, args: Forms, s: Scope, context: Context): Expr {
    if (!args.length) fail(f, 'expected a binding list');
    const { specials, forms } = declarations(args.slice(1));
    const sequential = op === 'LET*';
    const recursive = op === 'LABELS';
    const entries = list(args[0]);
    const inner = { ...s, vars: new Map(s.vars), functions: new Map(s.functions) };
    let bindings: Init[];
    if (op === 'FLET' || recursive) {
      const defs = entries.map(x => {
        const [v, ...args] = list(x);
        if (!v) fail(x, 'expected a function name');
        const name = symbol(v);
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
      body: seq(f, forms, bodyScope(inner, specials), context) };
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

  function expression(f: Form, s: Scope, context: Context): Expr {
    const base = at(f, context);
    if (isSymbol(f)) return constant(f.value) ? literal(f, context, f.value) : read(f, s, context);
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
    const builtin = (name: string): Expr => ({ ...at(f, 'one'), tag: 'function', name: world.cl(name) });
    const check = (min: number, max = min) => arity(f, args, min, max);
    function temporary(init: Expr, body: (read: Expr) => Expr): Expr {
      const id = bind(s, nil, 'lexical');
      return { ...base, tag: 'let', sequential: false, recursive: false, bindings: [{ id, init }],
        body: body({ ...at(f, 'one'), tag: 'read', id }) };
    }
    function assign(x: Form, value: Expr, demand: Context): Expr {
      const name = variable(x);
      return { ...at(x, demand), tag: 'set', target: s.vars.get(name) ?? name, value };
    }
    switch (op) {
      case 'QUOTE': check(1); return literal(f, context, args[0].value);
      case 'IF': {
        check(2, 3);
        return { ...base, tag: 'if', test: one(args[0]), then: expression(args[1], s, context),
          else: args[2] ? expression(args[2], s, context) : literal(f, context) };
      }
      case 'WHEN': case 'UNLESS': {
        check(1, Infinity);
        const body = seq(f, args.slice(1), s, context);
        const empty = literal(f, context);
        return { ...base, tag: 'if', test: one(args[0]), then: op === 'WHEN' ? body : empty,
          else: op === 'WHEN' ? empty : body };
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
      case 'LOCALLY': {
        const { forms, specials } = declarations(args);
        return seq(f, forms, bodyScope(s, specials), context);
      }
      case 'SETQ': case 'SETF': {
        if (args.length % 2) fail(f, 'expected variable and value pairs');
        if (!args.length) return literal(f, context);
        const forms: Expr[] = [];
        for (let i = 0; i < args.length; i += 2) {
          const demand = i + 2 === args.length ? context : 'discard';
          const place = args[i];
          if (op === 'SETF' && heap.kind(place.value) === 'pair') {
            const [accessor, ...indices] = list(place);
            const name = standard(accessor);
            if (name !== 'CHAR' && name !== 'SCHAR') fail(place, 'unsupported place');
            arity(place, indices, 2);
            const fn: Expr = { ...at(place, 'one'), tag: 'function', name: readerSyntax.intern('SET-CHAR') };
            forms.push({ ...at(place, demand), tag: 'call', fn, args: [...indices, args[i + 1]].map(one) });
          } else forms.push(assign(place, one(args[i + 1]), demand));
        }
        return forms.length === 1 ? forms[0] : { ...base, tag: 'seq', forms };
      }
      case 'INCF': case 'DECF': {
        check(1, 2);
        const delta = args[1] ? one(args[1]) : literal(f, 'one', heap.integer(1n));
        // A delta can itself update the place. Read the variable only after it runs.
        const update = (value: Expr) => assign(args[0], { ...at(f, 'one'), tag: 'call',
          fn: builtin(op === 'INCF' ? '+' : '-'), args: [read(args[0], s, 'one'), value] }, context);
        return delta.tag === 'literal' ? update(delta) : temporary(delta, update);
      }
      case 'PUSH':
        check(2);
        return assign(args[1], { ...at(f, 'one'), tag: 'call', fn: builtin('CONS'),
          args: [one(args[0]), read(args[1], s, 'one')] }, context);
      case 'POP': {
        check(1);
        return temporary(read(args[0], s, 'one'), saved => ({ ...base, tag: 'seq', forms: [
          assign(args[0], { ...at(f, 'one'), tag: 'call', fn: builtin('CDR'), args: [saved] }, 'discard'),
          { ...base, tag: 'call', fn: builtin('CAR'), args: [saved] },
        ] }));
      }
      case 'FUNCTION': check(1); return fn(args[0], s, context);
      case 'LAMBDA': return fn(f, s, context);
      case 'DEFUN': {
        check(2, Infinity);
        const name = symbol(args[0]);
        return { ...base, tag: 'defun', name, id: lambda(f, args.slice(1), s, name) };
      }
      case 'DEFVAR': case 'DEFPARAMETER': {
        const always = op === 'DEFPARAMETER';
        check(always ? 2 : 1, 3);
        return { ...base, tag: 'specialDef', name: variable(args[0]), always, init: args[1] && one(args[1]) };
      }
      case 'VALUES':
        if (s.functions.has(head.value)) break;
        return { ...base, tag: 'values', args: args.map(one) };
      case 'MULTIPLE-VALUE-BIND': {
        check(2, Infinity);
        const { forms, specials } = declarations(args.slice(2));
        const inner = { ...s, vars: new Map(s.vars) };
        const ids = list(args[0]).map(v => declare(inner, v, specials));
        return { ...base, tag: 'mvBind', ids, value: all(args[1]), body: seq(f, forms, bodyScope(inner, specials), context) };
      }
      case 'MULTIPLE-VALUE-CALL':
        check(1, Infinity);
        return { ...base, tag: 'mvCall', fn: one(args[0]), args: args.slice(1).map(all) };
      case 'MULTIPLE-VALUE-LIST':
        check(1);
        return { ...base, tag: 'mvCall', fn: builtin('LIST'), args: [all(args[0])] };
      case 'BLOCK':
        check(1, Infinity);
        return block(f, symbol(args[0]), args.slice(1), s, context);
      case 'RETURN': case 'RETURN-FROM': {
        const named = op === 'RETURN-FROM';
        check(named ? 1 : 0, named ? 2 : 1);
        const id = s.blocks.get(named ? symbol(args[0]) : nil);
        if (id === undefined) fail(f, 'unknown block');
        const x = args[named ? 1 : 0];
        return { ...base, tag: 'return', id, value: x ? all(x) : literal(f, 'all') };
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
  const entry: Scope = { owner: 0, vars: new Map(), functions: new Map(), blocks: new Map(), tags: new Map() };
  lambdas[0] = { body: expression(syntax, entry, 'all'), params: params(), captures: [] };
  return { bindings, lambdas };
}

/** One live occurrence, compiled against the declarations in its originating world. */
export function compiler(world: World, syntax: Form) {
  const graph = tk.graph('Common Lisp')
    .doc({ summary: 'Resolve one live form and plan its lexical captures.' })
    .node('syntax', () => syntax)
    .node('resolved', ['syntax'], form => resolve(world, form))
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

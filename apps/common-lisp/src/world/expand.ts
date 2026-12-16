import type { Span } from './core.ts';
import type { Word } from './heap.ts';
import type { Machine } from './machine.ts';
import type { Occurrence } from './reader.ts';
import type { World, Cell } from './world.ts';
import { Environment, proclaim, splitBody } from './environment.ts';
import { installTableMacros } from './hash-tables.ts';
import { installPackageMacros } from './packages.ts';
import { installCompilerSymbols } from './compiler-symbols.ts';
import { fault } from './faults.ts';
import { checked } from './primitives.ts';
import { installTypes } from './type-operators.ts';
import { destructure, macroLambda, patternPrimitives, quasiquote } from './pattern.ts';
import { installRecoveryMacros } from './recovery-macros.ts';
import { assignment, defsetf, modifyMacro, placeExpansion } from './places.ts';
import type { PlaceContext } from './places.ts';
import { printer } from './printer.ts';
import { asSyntax, functionName, occurrence, Syntax } from './syntax.ts';

export type ExpansionEvent = Span & {
  kind: 'macro' | 'symbol-macro' | 'compiler-macro';
  operator: string; before: string; after: string;
};
export type ExpansionContext = {
  expansion: Expansion; env: Environment; examined?: boolean;
  initialize?: (form: Occurrence, readOnly: boolean) => Word;
};
type Mode = 'once' | 'repeat' | 'compile';
type Evaluate = (form: Occurrence, env: Environment) => Word[];
type Site = { env: Environment; span: Span };
const synthetic = { file: '<macroexpand>', start: 0, end: 0 };
const read = (cell: Cell) => cell.bound ? cell.get() : undefined;
const assignments = new Set(['SETF', 'PSETF', 'PSETQ', 'INCF', 'DECF', 'PUSH', 'PUSHNEW', 'POP', 'REMF',
  'SHIFTF', 'ROTATEF', 'MULTIPLE-VALUE-SETQ']);
const builtin = new Set([...assignments, 'DEFMACRO', 'DEFINE-SYMBOL-MACRO', 'DEFINE-COMPILER-MACRO',
  'DEFINE-SETF-EXPANDER', 'DEFSETF', 'DEFINE-MODIFY-MACRO', 'DESTRUCTURING-BIND', 'DECLAIM',
  'DEFUN', 'DEFVAR', 'DEFPARAMETER', 'LAMBDA', 'MULTIPLE-VALUE-BIND', 'AND', 'OR', 'COND', 'PROG1', 'PROG2',
  'WHEN', 'UNLESS', 'RETURN', 'PROG', 'PROG*', 'DOLIST', 'DOTIMES', 'CASE', 'NTH-VALUE', 'MULTIPLE-VALUE-LIST']);

/** Fold from the right. Only the last AND/OR operand is in result
 * position. A successful test without a consequent returns its primary
 * value, so bind it once before branching. */
function branches(s: Syntax, op: 'AND' | 'OR' | 'COND', args: Word[]) {
  const { nil, t } = s.world;
  let i = args.length;
  let result = op !== 'COND' && i ? args[--i] : op === 'AND' ? t : nil;
  while (i) {
    const operand = args[--i];
    const [test, ...forms] = op === 'COND' ? s.items(operand) : [operand];
    if (test === undefined) fault('expected a test in COND');
    if (op === 'AND') result = s.call('IF', test, result, nil);
    else if (forms.length) result = s.call('IF', test, s.call('PROGN', ...forms), result);
    else {
      const value = s.fresh('TEST');
      result = s.call('LET', s.list(s.list(value, test)), s.call('IF', value, value, result));
    }
  }
  return result;
}

/** Evaluate the driver once outside the variable's scope. Use a fresh
 * binding on each iteration so escaping closures retain their own item. */
function iteration(s: Syntax, op: 'DOLIST' | 'DOTIMES', [driver, ...body]: Word[]) {
  const spec = s.items(driver);
  if (spec.length < 2 || spec.length > 3) throw Error('expected a variable, input and optional result in ' + op);
  const { nil } = s.world, [variable, input, result = nil] = spec;
  const { declarations, start } = splitBody(s, body, false);
  const next = s.fresh('NEXT'), done = s.fresh('DONE'), cursor = s.fresh('CURSOR');
  const list = op === 'DOLIST', limit = list ? nil : s.fresh('LIMIT');
  const state = list ? s.list(s.list(cursor, input)) : s.list(s.list(limit, input), s.list(cursor, 0n));
  const finished = list ? s.call('ENDP', cursor) : s.call('>=', cursor, limit);
  const bind = (value: Word, form: Word) =>
    s.call('LET', s.list(s.list(variable, value)), ...declarations, form);
  return s.call('BLOCK', nil, s.call('LET', state,
    s.call('TAGBODY', next,
      s.call('IF', finished, s.call('GO', done)),
      bind(list ? s.call('CAR', cursor) : cursor, s.call('TAGBODY', ...body.slice(start))),
      s.call('SETQ', cursor, s.call(list ? 'CDR' : '1+', cursor)),
      s.call('GO', next), done),
    bind(list ? nil : cursor, result)));
}

function lookup(world: World, env: Environment, name: Word, kind: 'macro' | 'compilerMacro' | 'symbolMacro') {
  if (kind === 'symbolMacro' && env.variables.has(name)) return env.variables.get(name);
  if (kind !== 'symbolMacro' && env.functions.has(name)) return kind === 'macro' ? env.functions.get(name) : undefined;
  return read(world.symbol(name)[kind]);
}

/** The lifetime of a lexical environment handle is exactly one invocation
 * of the expansion function, including calls made through the hook. */
export class MacroRuntime {
  readonly machine: Machine;
  readonly world: World;
  readonly evaluate: Evaluate;
  readonly hook: Word;
  readonly symbolExpander: Word;
  readonly definition: Word;
  readonly declaim: Word;
  observe?: (event: ExpansionEvent) => void;
  private readonly handles = new Map<Word, Site>();

  constructor(world: World, machine: Machine, evaluate: Evaluate) {
    this.world = world;
    this.machine = machine;
    this.evaluate = evaluate;
    const { heap, nil, t } = world;
    const ctk = world.package('CTK');
    const scoped = <T>(body: (e: Expansion) => T) =>
      heap.scope(keep => body(new Expansion(new Syntax(world, keep), this)));

    for (const [name, f] of patternPrimitives(world)) machine.install(name, f);
    this.hook = world.cl('*MACROEXPAND-HOOK*');
    world.symbol(this.hook).special = true;
    machine.assign(this.hook, world.symbol(world.cl('FUNCALL')).function.get());
    this.symbolExpander = machine.install('CTK:EXPAND-SYMBOL', ([name, handle]) =>
      [lookup(world, this.site(handle).env, name, 'symbolMacro') ?? name]);
    for (const name of [...builtin, 'QUASIQUOTE']) {
      const id = name === 'QUASIQUOTE' ? ctk.intern(name) : world.cl(name);
      world.symbol(id).macro.set(machine.procedure(checked(name, 2, ([form, handle]) =>
        scoped(e => [e.bootstrap(name, form, this.site(handle))])), 'BOOTSTRAP/' + name));
    }

    this.definition = ctk.intern('DEFINE-EXPANDER');
    machine.install(this.definition, ([kind, source, fn]) => {
      const sym = world.symbol(functionName(world, source));
      if (kind === world.cl('DEFMACRO')) {
        sym.function.clear();
        sym.macro.set(fn);
      } else if (kind === world.cl('DEFINE-SYMBOL-MACRO')) {
        if (sym.special || sym.value.constant) throw Error('invalid symbol macro name');
        sym.symbolMacro.set(fn);
      } else if (kind === world.cl('DEFINE-COMPILER-MACRO')) sym.compilerMacro.set(fn);
      else if (kind === world.cl('DEFINE-SETF-EXPANDER')) sym.setfExpander.set(fn);
      else throw Error('unknown expansion kind');
      return [source];
    });
    this.declaim = ctk.intern('DECLAIM');
    const declare = (specs: Word[]) => scoped(e => {
      proclaim(e.syntax, specs);
      return [nil];
    });
    machine.define('PROCLAIM', 1, declare);
    machine.install(this.declaim, declare);
    for (const [name, kind] of [['MACRO-FUNCTION', 'macro'], ['COMPILER-MACRO-FUNCTION', 'compilerMacro']] as const) {
      machine.define(name, [1, 2], ([source, handle]) =>
        [lookup(world, this.site(handle).env, functionName(world, source), kind) ?? nil]);
      machine.install(world.setter(world.cl(name)), ([fn, source]) => {
        const sym = world.symbol(functionName(world, source));
        if (kind === 'macro') sym.function.clear();
        if (fn === nil) sym[kind].clear();
        else sym[kind].set(fn);
        return [fn];
      });
    }
    for (const name of ['MACROEXPAND', 'MACROEXPAND-1']) {
      machine.define(name, [1, 2], ([form, handle = nil]) => scoped(e => {
        const { env, span } = this.site(handle);
        const result = e.expand(occurrence(world, form, span), env, name === 'MACROEXPAND' ? 'repeat' : 'once', handle);
        return [result.value, result.expanded ? t : nil];
      }));
    }
    machine.define('GET-SETF-EXPANSION', [1, 2], ([form, handle]) =>
      scoped(e => placeExpansion(e.places(this.site(handle)), form)));
    machine.define('EVAL', 1, ([form]) => evaluate(occurrence(world, form, { ...synthetic, file: '<eval>' }), new Environment()));
    installRecoveryMacros(this);
    installTypes(this);
    installCompilerSymbols(this);
    installPackageMacros(this);
    installTableMacros(this);
  }

  /** Register an expander that builds ordinary source forms in the same
   * temporary root scope as its access to lexical place expansion. */
  macro(name: string, generate: (s: Syntax, args: Word[], ctx: PlaceContext) => Word) {
    const { world, machine } = this;
    world.symbol(world.cl(name)).macro.set(machine.procedure(checked(name, 2, ([form, handle]) =>
      world.heap.scope(keep => {
        const s = new Syntax(world, keep);
        const ctx = new Expansion(s, this).places(this.site(handle));
        return [generate(s, s.items(form).slice(1), ctx)];
      })), 'MACRO/' + name));
  }

  private site(handle = this.world.nil): Site {
    if (handle === this.world.nil) return { env: new Environment(), span: synthetic };
    const site = this.handles.get(handle);
    if (!site) throw Error('inactive macro environment');
    return site;
  }

  invoke(fn: Word, value: Word, site: Site, custom = false, handle?: Word): Word[] {
    const key = handle ?? this.world.heap.allocate('record', []);
    if (handle === undefined) this.handles.set(key, site);
    try {
      return custom ? this.machine.call(fn, [value, key])
        : this.machine.call(this.machine.value(this.hook), [fn, value, key]);
    } finally {
      if (handle === undefined) this.handles.delete(key);
    }
  }
}

export class Expansion {
  readonly syntax: Syntax;
  readonly host?: MacroRuntime;
  constructor(syntax: Syntax, host?: MacroRuntime) {
    this.syntax = syntax;
    this.host = host;
  }
  private runtime() {
    if (!this.host) throw Error('Lisp macro functions require a live session');
    return this.host;
  }

  scope(op: string, bindings: Occurrence, env: Environment, specials: ReadonlySet<Word>) {
    const inner = new Environment(env);
    const { syntax: s } = this;
    for (const definition of s.items(bindings.value)) {
      const [name, params, ...body] = s.items(definition);
      if (name === undefined || params === undefined || s.world.heap.kind(name) !== 'symbol')
        throw Error('invalid binding in ' + op);
      if (op === 'SYMBOL-MACROLET') {
        if (body.length || specials.has(name) || s.world.symbol(name).special || s.world.symbol(name).value.constant)
          fault('invalid symbol macro binding');
        inner.variables.set(name, params);
      } else {
        const fn = macroLambda(s, name, params, body);
        const result = this.runtime().evaluate(occurrence(s.world, fn, bindings), env);
        inner.functions.set(name, s.keep(result[0]));
      }
    }
    return inner;
  }

  symbol(env: Environment, name: Word) { return lookup(this.syntax.world, env, name, 'symbolMacro'); }

  places(site: Site): PlaceContext {
    const { syntax } = this;
    const { world, keep } = syntax;
    return {
      syntax,
      expand: word => this.expand(occurrence(world, word, site.span), site.env, 'once').value,
      custom: place => {
        if (world.heap.kind(place) !== 'pair') return;
        const operator = world.heap.get(place, 0);
        if (world.heap.kind(operator) !== 'symbol' || site.env.functions.has(operator)) return;
        const fn = read(world.symbol(operator).setfExpander);
        if (fn !== undefined) return this.runtime().invoke(fn, place, site, true).map(keep);
      },
    };
  }

  /** Shared by session-backed expansion and passive compilation of bootstrap syntax. */
  bootstrap(op: string, form: Word, site: Site): Word {
    const { syntax: s } = this;
    const { world } = s;
    const [head, ...args] = s.items(form);
    if (assignments.has(op)) return assignment(this.places(site), op, args);
    const [name, spec, ...body] = args;
    switch (op) {
      case 'AND': case 'OR': case 'COND': return branches(s, op, args);
      case 'LAMBDA': return s.call('FUNCTION', form);
      case 'PROG1': case 'PROG2': {
        const i = op === 'PROG2' ? 1 : 0;
        if (args.length <= i) fault('missing result form for ' + op);
        const first = s.call('MULTIPLE-VALUE-PROG1', s.call('VALUES', args[i]), ...args.slice(i + 1));
        return i ? s.call('PROGN', name, first) : first;
      }
      case 'MULTIPLE-VALUE-BIND': case 'DEFUN': return s.internal('%' + op, ...args);
      case 'DEFVAR': case 'DEFPARAMETER': {
        if (args.length < (op === 'DEFVAR' ? 1 : 2) || args.length > 3)
          fault('expected a variable, initial value and optional documentation in ' + op);
        const definition = s.internal('%' + op, ...args.slice(0, 2));
        if (!body.length) return definition;
        const variable = s.quote(name);
        const place = s.call('DOCUMENTATION', variable, s.quote(world.cl('VARIABLE')));
        return s.call('PROGN', definition, s.call('SETF', place, body[0]), variable);
      }
      case 'DEFMACRO': case 'DEFINE-COMPILER-MACRO': case 'DEFINE-SETF-EXPANDER': {
        if (args.length < 2) throw Error('expected a name and lambda list for ' + op);
        const fn = macroLambda(s, functionName(world, name), spec, body, op);
        return s.internal('DEFINE-EXPANDER', s.quote(head), s.quote(name), s.call('FUNCTION', fn));
      }
      case 'DEFINE-SYMBOL-MACRO':
        if (args.length !== 2) throw Error('expected a name and expansion');
        return s.internal('DEFINE-EXPANDER', s.quote(head), s.quote(name), s.quote(spec));
      case 'DEFSETF': return defsetf(s, args);
      case 'DEFINE-MODIFY-MACRO': return modifyMacro(s, args);
      case 'DECLAIM': return s.internal('DECLAIM', ...args.map(arg => s.quote(arg)));
      case 'DESTRUCTURING-BIND': return destructure(s, name, spec, body);
      case 'QUASIQUOTE': return quasiquote(s, name);
      case 'NTH-VALUE':
        if (args.length !== 2) throw Error('expected an index and a form in NTH-VALUE');
        return s.call('NTH', name, s.call('MULTIPLE-VALUE-LIST', spec));
      case 'CASE': {
        const key = s.fresh('KEY');
        let result = world.nil;
        for (let i = args.length - 1; i > 0; i--) {
          const [keys, ...body] = s.items(args[i]);
          const clause = s.call('PROGN', ...body);
          if (keys === world.t || keys === world.cl('OTHERWISE')) {
            if (i !== args.length - 1) throw Error('default CASE clause must be last');
            result = clause;
          } else if (keys !== world.nil) {
            const test = world.heap.kind(keys) === 'pair' ? 'MEMBER' : 'EQL';
            result = s.call('IF', s.call(test, key, s.quote(keys)), clause, result);
          }
        }
        return s.call('LET', s.list(s.list(key, name)), result);
      }
      case 'MULTIPLE-VALUE-LIST':
        return s.call('MULTIPLE-VALUE-CALL', s.call('FUNCTION', world.cl('LIST')), ...args);
      case 'WHEN': case 'UNLESS': {
        const body = s.call('PROGN', ...args.slice(1));
        return op === 'WHEN' ? s.call('IF', name, body) : s.call('IF', name, world.nil, body);
      }
      case 'PROG': case 'PROG*': {
        if (!args.length) throw Error('expected bindings in ' + op);
        const body = args.slice(1), { declarations, start } = splitBody(s, body, false);
        return s.call('BLOCK', world.nil, s.call(op === 'PROG' ? 'LET' : 'LET*', name,
          ...declarations, s.call('TAGBODY', ...body.slice(start))));
      }
      case 'DOLIST': case 'DOTIMES': return iteration(s, op, args);
      case 'RETURN': return s.call('RETURN-FROM', world.nil, ...args);
      default: throw Error('unknown bootstrap macro ' + op);
    }
  }

  /** Expand only the outermost operator. The resolver controls recursion
   * into expression positions and supplies the environment at each one. */
  expand(form: Occurrence, env: Environment, mode: Mode, handle?: Word) {
    const { syntax: s, host } = this;
    const { world, keep } = s;
    const { heap, nil } = world;
    const { file, start, end } = form;
    const span = { file, start, end }, site = { env, span };
    const seen = new Set<Word>();
    let value = form.value;
    function record(kind: ExpansionEvent['kind'], name: Word, result: Word) {
      keep(result);
      if (host?.observe) {
        // Macro output may contain live objects, for example an EQL
        // specializer. Inspection must not require readable serialization.
        const output = printer(world);
        host.observe({ ...span, kind, operator: world.symbol(name).name,
          before: output.print(value, 'escape'), after: output.print(result, 'escape') });
      }
      if (mode !== 'once' && seen.has(value)) throw Error(file + ':' + start + ': cyclic macro expansion');
      seen.add(value);
      value = result;
    }
    do {
      const type = heap.kind(value);
      if (type === 'symbol') {
        const replacement = this.symbol(env, value);
        if (replacement === undefined) break;
        record('symbol-macro', value, host
          ? host.invoke(host.symbolExpander, value, site, false, handle)[0] ?? nil : replacement);
        continue;
      }
      if (type !== 'pair') break;
      const name = heap.get(value, 0);
      if (heap.kind(name) !== 'symbol') break;
      if (mode === 'compile' && host) {
        const target = this.compilerTarget(value, name);
        if (target !== undefined && !(env.notinline.get(target) ?? world.symbol(target).notinline)) {
          const fn = lookup(world, env, target, 'compilerMacro');
          if (fn !== undefined) {
            const result = host.invoke(fn, value, site)[0] ?? nil;
            if (result !== value) {
              record('compiler-macro', target, result);
              continue;
            }
          }
        }
      }
      const op = s.name(name);
      if (!host && !env.functions.has(name) && (op && builtin.has(op) || name === world.package('CTK').find('QUASIQUOTE'))) {
        record('macro', name, this.bootstrap(op ?? 'QUASIQUOTE', value, site));
        continue;
      }
      const fn = lookup(world, env, name, 'macro');
      if (fn === undefined) break;
      record('macro', name, this.runtime().invoke(fn, value, site, false, handle)[0] ?? nil);
    } while (mode !== 'once');
    return { value, expanded: seen.size !== 0 };
  }

  head(form: Occurrence, env: Environment) {
    const { value, expanded } = this.expand(form, env, 'compile');
    return expanded ? occurrence(this.syntax.world, value, form, form.children) : asSyntax(this.syntax.world, form);
  }

  private compilerTarget(value: Word, name: Word) {
    const { syntax: s } = this;
    const { world } = s;
    const { heap } = world;
    if (name !== world.cl('FUNCALL')) return name;
    const tail = heap.get(value, 1);
    if (heap.kind(tail) !== 'pair') return;
    const fn = heap.get(tail, 0);
    if (heap.kind(fn) !== 'pair' || heap.get(fn, 0) !== world.cl('FUNCTION')) return;
    const [, target] = s.items(fn);
    if (target === undefined) return;
    if (heap.kind(target) === 'symbol') return target;
    if (heap.kind(target) === 'pair' && heap.get(target, 0) === world.cl('SETF')) return functionName(world, target);
  }
}

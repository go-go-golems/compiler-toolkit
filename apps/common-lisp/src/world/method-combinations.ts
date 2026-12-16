import { isString, text } from './array-text.ts';
import { Environment } from './environment.ts';
import type { MacroRuntime } from './expand.ts';
import { fault, typeFault } from './faults.ts';
import type { Generic, Method, Selection } from './generic-dispatch.ts';
import type { Word } from './heap.ts';
import { list, unpack } from './list.ts';
import { MethodCalls, type Plan, type Result } from './method-call.ts';
import { effectiveLambda, expandCall } from './method-effective.ts';
import { defineCombination, groupMethods, order } from './method-groups.ts';
import { occurrence, Syntax } from './syntax.ts';

/** A named definition owns one record. Short definitions specify an
 * operator and its unary policy. Long ones hold a lexical form generator
 * and the argument-binding recipe used by each compiled effective form. */
export class Combinations {
  private readonly macros: MacroRuntime;
  private readonly calls: MethodCalls;

  constructor(macros: MacroRuntime, calls: MethodCalls, method: (object: Word) => Method, synthetic: (body: Word) => Method) {
    this.macros = macros;
    this.calls = calls;
    const { world: w, machine: m } = macros, { heap: h, nil } = w;
    const define = ([name, doc, generator, arg, meta]: Word[]) => {
      if (doc !== nil && !isString(h, doc)) typeFault(w, doc, 'STRING', 'expected combination documentation');
      const object = h.allocate('record', [w.cl('METHOD-COMBINATION'), generator, arg, meta]);
      const symbol = w.symbol(name);
      m.documentation(object, doc === nil ? null : text(h, doc));
      symbol.methodCombination.set(object);
      return [name];
    };
    for (const name of ['+', 'AND', 'APPEND', 'LIST', 'MAX', 'MIN', 'NCONC', 'OR', 'PROGN']) {
      const op = w.cl(name);
      define([op, nil, nil, op, nil]);
    }
    macros.macro('DEFINE-METHOD-COMBINATION', defineCombination);
    m.define('CTK:DEFINE-COMBINATION', 5, define);
    m.define('CTK:GROUP-METHODS', [1], ([entries, ...descriptors]) => h.scope(keep =>
      groupMethods(new Syntax(w, keep), m, unpack(w, entries).map(method), descriptors)));
    m.define('CTK:EXPAND-CALL-METHOD', 5, ([token, ids, params, first, options]) => h.scope(keep =>
      [expandCall(new Syntax(w, keep), token, ids, params, first, options)]));
    m.install('CTK:CALL-METHOD', ([token, explicit, ...entries]) => h.scope(keep => {
      const { plan, args } = calls.context(token);
      const chain = entries.map(x => {
        if (h.kind(x) !== 'closure') return method(x);
        const made = synthetic(x);
        keep(made.object);
        return made;
      });
      if (explicit === nil) return calls.enter(plan, chain[0], args, false);
      const captures = chain.map(m => m.object);
      return calls.chain({ ...plan, captures }, chain, args);
    }));
    m.define('CTK:METHOD-WHOLE', 1, ([token]) => [list(h, calls.context(token).args)]);
    m.define('CTK:METHOD-REST', 1, ([token]) => {
      const { args, plan } = calls.context(token), signature = plan.generic.signature!;
      return [list(h, args.slice(signature.required + signature.optional))];
    });
    m.define('CTK:METHOD-POSITIONS', 3, ([token, r, o]) => {
      const { args, plan } = calls.context(token), signature = plan.generic.signature!;
      const n = Number(h.integerValue(r)), opt = Number(h.integerValue(o));
      const actual = Array.from({ length: n }, (_, i) => i < signature.required ? args[i] : nil);
      const start = signature.required;
      return [list(h, actual.concat(args.slice(start, start + Math.min(opt, signature.optional))))];
    });
    for (const name of ['INVALID-METHOD-ERROR', 'METHOD-COMBINATION-ERROR']) {
      const skip = name === 'INVALID-METHOD-ERROR' ? 1 : 0;
      m.define(name, [skip + 1], args => {
        const [message] = m.call(w.cl('FORMAT'), [nil, ...args.slice(skip)]);
        return fault(name + ': ' + text(h, message), 'ERROR');
      });
    }
  }

  /** Compile this once per world. All normal completion and transfer
   * semantics, including saving a primary packet across after methods,
   * then use ordinary Lisp control flow on the explicit VM stack. */
  private series(s: Syntax) {
    const { world: w } = s, pkg = w.package('CTK');
    const fn = w.symbol(pkg.intern('STANDARD-METHOD-SERIES')).function;
    if (!fn.bound) {
      const token = s.fresh('STATE'), before = s.fresh('BEFORE'), primary = s.fresh('PRIMARY');
      const after = s.fresh('AFTER'), method = s.fresh('METHOD');
      const aux = (group: Word) => s.call('DOLIST', s.list(method, group),
        s.internal('CALL-METHOD', token, w.nil, method));
      const invoke = s.call('APPLY', s.call('FUNCTION', pkg.intern('CALL-METHOD')), token, w.t, primary);
      const body = s.call('LAMBDA', s.list(token, before, primary, after), aux(before),
        s.call('MULTIPLE-VALUE-PROG1', invoke, aux(after)));
      const form = occurrence(w, s.call('FUNCTION', body), { file: '<standard methods>', start: 0, end: 0 });
      fn.set(this.macros.evaluate(form, new Environment())[0]);
    }
    return fn.get();
  }

  private standard(plan: Plan, args: Word[]): Result {
    const { methods } = plan, w = this.macros.world;
    const around: Method[] = [], before: Method[] = [], after: Method[] = [], primary: Method[] = [];
    for (const method of methods) {
      const [q, ...more] = method.qualifiers;
      if (more.length) fault('too many qualifiers for standard method combination', 'ERROR');
      if (q === undefined) primary.push(method);
      else if (q === w.keyword('BEFORE')) before.push(method);
      else if (q === w.keyword('AFTER')) after.push(method);
      else if (q === w.keyword('AROUND')) around.push(method);
      else fault('invalid standard method qualifier', 'ERROR');
    }
    if (!primary.length) fault('no primary method', 'ERROR');
    after.reverse();
    return this.calls.chain(plan, around, args, actual => {
      if (!before.length && !after.length) return this.calls.chain(plan, primary, actual);
      return w.heap.scope(keep => {
        const s = new Syntax(w, keep);
        const token = keep(this.calls.token({ plan, args: actual }));
        const group = (methods: Method[]) => s.list(...methods.map(m => m.object));
        return { fn: this.series(s), args: [token, group(before), group(primary), group(after)] };
      });
    });
  }

  private short(s: Syntax, plan: Plan, operator: Word, identity: Word) {
    const { world: w } = s, [name, direction = w.keyword('MOST-SPECIFIC-FIRST'), ...extra] = plan.generic.combination;
    if (extra.length) fault('too many arguments to short method combination', 'ERROR');
    const primaries: Word[] = [], around: Word[] = [];
    for (const method of plan.methods) {
      const [q, ...more] = method.qualifiers;
      if (more.length || (q !== name && q !== w.keyword('AROUND')))
        fault('invalid qualifier for short method combination', 'ERROR');
      (q === name ? primaries : around).push(method.object);
    }
    if (!primaries.length) fault('missing primary methods for short method combination', 'ERROR');
    if (order(s, direction)) primaries.reverse();
    const operands = primaries.map(m => s.call('CALL-METHOD', m));
    const form = identity !== w.nil && operands.length === 1 ? operands[0] : s.list(operator, ...operands);
    return !around.length ? form : s.call('CALL-METHOD', around[0],
      s.list(...around.slice(1), s.call('MAKE-METHOD', form)));
  }

  private compile(s: Syntax, plan: Plan) {
    const w = s.world, h = w.heap, { generic, methods } = plan;
    const [name, ...options] = generic.combination;
    const definition = w.symbol(name).methodCombination;
    if (!definition.bound) fault('undefined method combination ' + w.symbol(name).name, 'ERROR');
    const record = s.keep(definition.get());
    const generator = h.get(record, 1), first = h.get(record, 2), second = h.get(record, 3);
    const ids = methods.map(m => m.object);
    const long = generator !== w.nil;
    const result = long
      ? s.keep(this.calls.machine.call(generator, [generic.fn, s.list(...ids), ...options])[0] ?? w.nil)
      : this.short(s, plan, first, second);
    const lambda = effectiveLambda(s, ids, result, long ? first : w.nil, long ? s.items(second) : []);
    const form = occurrence(w, lambda, { file: '<effective ' + w.symbol(name).name + '>', start: 0, end: 0 });
    return this.macros.evaluate(form, new Environment())[0];
  }

  apply(generic: Generic, selection: Selection, args: Word[]): Result {
    const { world: w } = this.macros;
    const plan = { generic, methods: selection.methods };
    if (!generic.combination.length || generic.combination[0] === w.cl('STANDARD'))
      return this.standard(plan, args);
    return w.heap.scope(keep => {
      // A combination body can itself mutate the method table and invoke
      // another generic. A cache entry can be evicted during that call.
      for (const method of plan.methods) keep(method.object);
      const compiled = selection.plan ??= this.compile(new Syntax(w, keep), plan);
      return this.calls.effective(plan, keep(compiled), args);
    });
  }
}

import { readGenerics, writeGenerics } from './generic-wire.ts';
import type { Read, Ref } from './wire.ts';
import { isString, text } from './array-text.ts';
import { specialOperator } from './compiler-symbols.ts';
import type { MacroRuntime } from './expand.ts';
import { fault, typeFault } from './faults.ts';
import { Dispatch } from './generic-cache.ts';
import { agreement, arity, congruent, select, validateKeys, type Generic, type Method, type Specializer } from './generic-dispatch.ts';
import type { Word } from './heap.ts';
import { list, unpack } from './list.ts';
import type { Machine } from './machine.ts';
import { parseKeywords } from './keywords.ts';
import { Combinations } from './method-combinations.ts';
import { MethodCalls } from './method-call.ts';
import { classDesignator, defineGeneric, defineMethod, parameters } from './method-syntax.ts';
import { functionName, Syntax } from './syntax.ts';
import type { World } from './world.ts';

type SystemMethod = {
  optional?: number; rest?: boolean; keys?: Word[]; allowOtherKeys?: boolean;
  initargs?: boolean;
};
export interface MethodTable {
  builtin(name: Word, specializers: Word[], body: Method['body'], options?: SystemMethod): Word;
  remove(method: Word): void;
  keywords(name: Word, required: Word[]): Set<Word> | undefined;
  call(name: Word, args: Word[]): Word[];
  overridden(name: Word, args: Word[], defaults: Word | readonly Word[]): boolean;
}

function* edges(g: Generic) {
  yield g.name;
  yield* g.combination;
  yield* g.parameters ?? [];
  yield* g.signature?.keys ?? [];
  for (const method of g.methods) yield method.object;
}
function* methodEdges(m: Method) {
  if (m.owner) yield m.owner.fn;
  if (typeof m.body === 'bigint') yield m.body;
  yield* m.signature.keys ?? [];
  yield* m.qualifiers;
  for (const spec of m.specializers) yield 'cls' in spec ? spec.cls : spec.eql;
}

/** System methods and Lisp definitions share the same collectible objects.
 * The two indexes below are weak with respect to the Lisp heap. */
export class Generics implements MethodTable {
  readonly lookup: Dispatch;
  private readonly world: World;
  private readonly machine: Machine;
  private readonly combinations: Combinations;
  readonly builtins = new Map<string, Word>();
  private readonly functions = new Map<Word, Generic>();
  private readonly methods = new Map<Word, Method>();
  private readonly callable: (capture: Word) => Word;

  constructor(world: World, machine: Machine, macros: MacroRuntime) {
    this.world = world;
    this.lookup = new Dispatch(world);
    this.machine = machine;
    this.callable = machine.binder((fn, args) => this.dispatch(this.generic(fn), args), 'GENERIC-FUNCTION');
    this.combinations = new Combinations(macros, new MethodCalls(world, machine), x => this.method(x),
      body => this.create({ signature: { required: 0, optional: 0, rest: true, allowOtherKeys: false },
        qualifiers: [], specializers: [], body }));
    this.protocol();
    this.definitions(macros);
  }

  close() {
    this.lookup.clear();
    this.functions.clear();
    this.methods.clear();
  }

  private generic(fn: Word) {
    return this.functions.get(fn) ?? typeFault(this.world, fn, 'GENERIC-FUNCTION', 'expected a generic function');
  }
  private method(object: Word) {
    return this.methods.get(object) ?? typeFault(this.world, object, 'METHOD', 'expected a method');
  }

  private ensure(name: Word, system = false) {
    const w = this.world, h = w.heap, symbol = w.symbol(name);
    if (symbol.function.bound) {
      const existing = this.functions.get(symbol.function.get());
      if (existing) return existing;
    }
    if (!system && (symbol.function.bound || symbol.macro.bound || specialOperator(w, name)))
      fault('cannot redefine a non-generic binding as a generic function');
    const fn = this.callable(w.nil);
    h.set(fn, 1, fn);
    const g: Generic = { fn, name, methods: [], order: [], revision: 0, combination: [] };
    this.trackGeneric(g);
    symbol.function.set(fn);
    return g;
  }

  private trackGeneric(g: Generic) {
    const { lookup, world } = this, { fn } = g;
    const retire = world.types.registerGeneric(fn);
    this.functions.set(fn, g);
    world.heap.attach(fn, function* () { yield* edges(g); yield* lookup.references(g); }, () => {
      lookup.retire(g);
      retire();
      this.functions.delete(fn);
    });
  }

  private create(data: Omit<Method, 'object'>) {
    const w = this.world;
    const object = w.heap.allocate('record', [w.cl('STANDARD-METHOD')]);
    const m = { object, ...data };
    this.trackMethod(m);
    return m;
  }

  private trackMethod(m: Method) {
    const { object } = m;
    this.methods.set(object, m);
    this.world.heap.attach(object, () => methodEdges(m), () => { this.methods.delete(object); });
  }

  save(ref: Ref, include: (word: Word) => boolean) {
    const functions = [...this.functions.values()].filter(g => include(g.fn));
    const methods = [...this.methods.values()].filter(m => include(m.object));
    return writeGenerics(functions, methods, ref);
  }

  restore(data: unknown, read: Read) {
    this.lookup.clear();
    const { functions, methods } = readGenerics(this.world, data, read, this.methods);
    this.functions.clear();
    this.methods.clear();
    for (const m of methods) {
      // A kernel method already has the destination's traced metadata.
      if (typeof m.body === 'function') this.methods.set(m.object, m);
      else this.trackMethod(m);
    }
    for (const g of functions) this.trackGeneric(g);
  }

  private add(g: Generic, method: Method) {
    if (method.owner && method.owner !== g) fault('method already belongs to a generic function', 'ERROR');
    if (g.signature) congruent(g.signature, method.signature);
    else {
      const { required, optional, rest, keys } = method.signature;
      g.signature = { required, optional, rest, keys: keys && [], allowOtherKeys: false };
      g.order = method.specializers.map((_, i) => i);
    }
    const prior = g.methods.find(m => agreement(this.world, m, method.qualifiers, method.specializers));
    if (prior === method) return;
    if (prior) this.remove(prior.object);
    g.methods.push(method);
    method.owner = g;
    g.revision++;
  }

  builtin(name: Word, specializers: Word[], body: Method['body'], options: SystemMethod = {}) {
    const { optional = 0, rest = false, keys, allowOtherKeys = false } = options;
    return this.world.heap.scope(keep => {
      keep(name);
      specializers.forEach(keep);
      if (typeof body === 'bigint') keep(body);
      keys?.forEach(keep);
      const g = this.ensure(name, true);
      keep(g.fn);
      const signature = { required: specializers.length, optional, rest, keys, allowOtherKeys };
      const m = this.create({ body, direct: typeof body === 'bigint', signature, initargs: options.initargs,
        qualifiers: [], specializers: specializers.map(cls => ({ cls })) });
      if (typeof body === 'function') {
        const w = this.world;
        const key = JSON.stringify([w.symbol(name).name, ...specializers.map(cls => w.symbol(w.types.className(cls)!).name)]);
        if (this.builtins.has(key)) throw Error('duplicate kernel method ' + key);
        this.builtins.set(key, m.object);
      }
      this.add(g, m);
      return m.object;
    });
  }

  remove(object: Word) {
    const m = this.methods.get(object);
    if (!m?.owner) return;
    const g = m.owner;
    g.methods.splice(g.methods.indexOf(m), 1);
    m.owner = undefined;
    m.inline = false;
    g.revision++;
  }

  keywords(name: Word, required: Word[]) {
    const g = this.generic(this.machine.fn(name));
    return select(this.world, g, required).keys;
  }

  call(name: Word, args: Word[]) { return this.machine.call(name, args); }

  /** Avoid running the default printer or literal externalizer twice.
   * Additional around/before/after methods count as overrides as well. */
  overridden(name: Word, args: Word[], defaults: Word | readonly Word[]) {
    const g = this.functions.get(this.machine.fn(name));
    if (!g) return true;
    const other = (m: Method) => typeof defaults === 'bigint' ? m.object !== defaults : !defaults.includes(m.object);
    if (!g.methods.some(other)) return false;
    return this.lookup.select(g, args).methods.some(other);
  }

  private dispatch(g: Generic, args: Word[]) {
    arity(g, args);
    const selected = this.lookup.select(g, args);
    const first = selected.methods[0];
    if (!first) {
      const name = this.world.cl('NO-APPLICABLE-METHOD');
      if (name === g.name) fault('no applicable method', 'ERROR');
      return { fn: name, args: [g.fn, ...args] };
    }
    validateKeys(this.world, g, selected, args);
    return this.combinations.apply(g, selected, args);
  }

  private specializers(specs: Word) {
    const w = this.world, h = w.heap;
    return unpack(w, specs).map((value): Specializer => {
      if (w.types.isClass(value)) return { cls: value };
      // SBCL also admits a class name in FIND-METHOD. Resolve it once,
      // so a detached class never compares equal by spelling alone.
      if (h.kind(value) === 'symbol') return { cls: w.types.requireClass(value) };
      if (h.kind(value) === 'pair') {
        const [kind, literal, ...rest] = unpack(w, value);
        if (kind === w.cl('EQL') && literal !== undefined && !rest.length) return { eql: literal };
      }
      return typeFault(w, value, 'CLASS', 'expected a class or EQL specializer');
    });
  }

  private document(object: Word, value: Word) {
    const { heap: h, nil } = this.world;
    if (value !== nil && !isString(h, value)) typeFault(this.world, value, 'STRING', 'expected documentation string');
    this.machine.documentation(object, value === nil ? null : text(h, value));
  }

  private definitions(macros: MacroRuntime) {
    const w = this.world, { heap: h, nil } = w;
    const define = (source: Word, args: Word[], replaceInline: boolean) => h.scope(keep => {
      const s = new Syntax(w, keep);
      const name = functionName(w, source);
      const keys = ['LAMBDA-LIST', 'ARGUMENT-PRECEDENCE-ORDER', 'DOCUMENTATION', 'DECLARE', 'ENVIRONMENT',
        'GENERIC-FUNCTION-CLASS', 'METHOD-CLASS', 'METHOD-COMBINATION'];
      const options = parseKeywords(w, args, 0, keys.map(k => w.keyword(k)));
      const get = (key: string) => options.get(w.keyword(key));
      for (const kind of ['GENERIC-FUNCTION', 'METHOD']) {
        const value = get(kind + '-CLASS');
        if (value !== undefined && classDesignator(s, value) !== w.types.requireClass(w.cl('STANDARD-' + kind)))
          fault('expected the standard ' + kind + ' class', 'ERROR');
      }
      const params = get('LAMBDA-LIST'), precedence = get('ARGUMENT-PRECEDENCE-ORDER');
      const parsed = params === undefined ? undefined : parameters(s, params, false);
      const g = this.ensure(name);
      if (parsed) for (const m of g.methods)
        if (!(replaceInline && m.inline)) congruent(parsed.signature, m.signature);
      const required = parsed?.required ?? g.parameters;
      let order = parsed?.required.map((_, i) => i);
      if (precedence !== undefined) {
        const names = s.items(precedence);
        if (!required || names.length !== required.length || new Set(names).size !== names.length ||
            !names.every(n => required.includes(n))) fault('invalid argument precedence order');
        order = names.map(n => required.indexOf(n));
      }
      const combination = get('METHOD-COMBINATION');
      if (combination !== undefined) {
        const spec = h.kind(combination) === 'symbol' ? [combination] : s.items(combination);
        if (!spec.length || h.kind(spec[0]) !== 'symbol') fault('expected method combination name');
        if (spec[0] === w.cl('STANDARD') && spec.length > 1) fault('standard combination takes no arguments');
        g.combination = spec;
      }
      if (get('DOCUMENTATION') !== undefined) this.document(g.fn, get('DOCUMENTATION')!);
      if (replaceInline) for (const m of g.methods.slice()) if (m.inline) this.remove(m.object);
      if (parsed) { g.signature = parsed.signature; g.parameters = parsed.required; }
      if (order) g.order = order;
      g.revision++;
      return [g.fn];
    });
    this.machine.define('ENSURE-GENERIC-FUNCTION', [1], ([source, ...options]) => define(source, options, false));
    this.machine.define('CTK:DEFINE-GENERIC', 2, ([source, opts]) => define(source, unpack(w, opts), true));
    this.machine.define('CTK:INSTALL-METHOD', 7, ([source, q, params, specs, body, doc, inline]) => h.scope(keep => {
      const s = new Syntax(w, keep);
      const { signature, required } = parameters(s, params, true);
      const qualifiers = s.items(q), specializers = this.specializers(specs);
      const g = this.ensure(functionName(w, source));
      if (!g.signature) g.parameters = required;
      const method = this.create({ qualifiers, specializers, signature, body, inline: inline !== nil });
      this.document(method.object, doc);
      this.add(g, method);
      return [method.object];
    }));
    macros.macro('DEFGENERIC', defineGeneric);
    macros.macro('DEFMETHOD', (s, [source, ...description]) => defineMethod(s, source, description));
  }

  private protocol() {
    const w = this.world, { heap: h, nil, t } = w;
    const install = (name: string, classes: string[], fn: (args: Word[]) => Word[], options?: SystemMethod) =>
      this.builtin(w.cl(name), classes.map(c => w.types.requireClass(w.cl(c))), fn, options);
    const gf = 'STANDARD-GENERIC-FUNCTION', method = 'STANDARD-METHOD';
    install('NO-APPLICABLE-METHOD', ['T'], () => fault('no applicable method', 'ERROR'), { rest: true });
    install('NO-NEXT-METHOD', [gf, method], () => fault('no next method', 'ERROR'), { rest: true });
    install('ADD-METHOD', [gf, 'METHOD'], ([fn, m]) => { this.add(this.generic(fn), this.method(m)); return [fn]; });
    install('REMOVE-METHOD', [gf, 'T'], ([fn, m]) => {
      if (this.methods.get(m)?.owner?.fn === fn) this.remove(m);
      return [fn];
    });
    install('COMPUTE-APPLICABLE-METHODS', [gf, 'T'], ([fn, actual]) => {
      const g = this.generic(fn), args = unpack(w, actual);
      if (args.length < g.order.length) fault('too few required arguments');
      return [list(h, select(w, g, args).methods.map(m => m.object))];
    });
    install('METHOD-QUALIFIERS', [method], ([m]) => [list(h, this.method(m).qualifiers)]);
    install('FUNCTION-KEYWORDS', [method], ([m]) => {
      const { keys, allowOtherKeys } = this.method(m).signature;
      return [list(h, keys ?? []), allowOtherKeys ? t : nil];
    });
    install('FIND-METHOD', [gf, 'T', 'T'], ([fn, quals, specs, errorp = t]) => {
      const g = this.generic(fn), qualifiers = unpack(w, quals);
      const specializers = this.specializers(specs);
      if (specializers.length !== g.order.length) fault('wrong number of specializers', 'ERROR');
      const found = g.methods.find(m => agreement(w, m, qualifiers, specializers));
      if (!found && errorp !== nil) fault('no matching method', 'ERROR');
      return [found?.object ?? nil];
    }, { optional: 1 });
  }
}

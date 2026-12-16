import { text } from './array-text.ts';
import { checkSlot, classForm, decodeDefinition, definition, definitionEdges, fieldEdges, fields, slotNames, suppliedValue, type Definition, type Fields } from './class-forms.ts';
import type { MacroRuntime } from './expand.ts';
import { classFields } from './class-wire.ts';
import { entries, list as sequence, replace, row, value, type Read, type Ref } from './wire.ts';
import { fault, typeFault } from './faults.ts';
import type { MethodTable } from './generics.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import type { Machine } from './machine.ts';
import { subset, type Type } from './type-proof.ts';
import { unpack } from './list.ts';
import type { World } from './world.ts';

type ConditionLayout = Fields & { report?: Word; locals?: Word };

function state() {
  return row({
    unbound: value, definitions: entries(value, classFields().definition), installed: entries(value, sequence(value)),
  });
}

const standardSlots: [string, string[]][] = [
  ['SIMPLE-CONDITION', ['FORMAT-CONTROL', 'FORMAT-ARGUMENTS']],
  ['TYPE-ERROR', ['DATUM', 'EXPECTED-TYPE']],
  ['CELL-ERROR', ['NAME']],
  ['UNBOUND-SLOT', ['INSTANCE']],
  ['ARITHMETIC-ERROR', ['OPERATION', 'OPERANDS']],
  ['FILE-ERROR', ['PATHNAME']],
  ['STREAM-ERROR', ['STREAM']],
  ['PACKAGE-ERROR', ['PACKAGE']],
  ['PRINT-NOT-READABLE', ['OBJECT']],
];

/** Conditions keep their nominal type followed, when there are local
 * slots, by their original name order and one inline word per local.
 * Inherited class slots always use the defining class's current cell. */
export class ConditionClasses {
  private readonly world: World;
  private readonly machine: Machine;
  private readonly definitions = new Map<Word, Definition>();
  private readonly layouts = new Map<Word, ConditionLayout>();
  private readonly methods: MethodTable;
  private readonly reader: (slot: Word) => Word;
  private readonly writer: (slot: Word) => Word;
  private readonly installed = new Map<Word, Word[]>();
  private readonly release: () => void;
  private unbound: Word;

  constructor(world: World, machine: Machine, macros: MacroRuntime, methods: MethodTable) {
    this.methods = methods;
    this.world = world;
    this.machine = machine;
    this.reader = machine.binder((slot, [obj]) => [this.bound(obj, slot)], 'CONDITION-READER');
    this.writer = machine.binder((slot, [v, obj]) => [this.write(obj, slot, v)], 'CONDITION-WRITER');
    this.unbound = world.uninterned('UNBOUND-SLOT');
    this.release = world.heap.worldRoots(() => this.roots());
    const { nil } = world;
    for (const [name, fields] of standardSlots) {
      const d = definition();
      for (const field of fields) {
        const slot = world.keyword(field);
        d.slots.set(slot, { name: slot, keys: [slot] });
        d.access.set(world.cl(name + '-' + field), { write: false, slot });
      }
      if (name === 'SIMPLE-CONDITION')
        d.defaults.set(world.keyword('FORMAT-ARGUMENTS'), machine.procedure(() => [nil], 'DEFAULT-FORMAT-ARGUMENTS'));
      this.register(world.cl(name), d);
    }
    machine.define('MAKE-CONDITION', [1], ([name, ...args]) => [this.make(name, args)]);
    machine.define('CTK:INSTALL-CONDITION', [3], args => [this.install(args)]);
    macros.macro('DEFINE-CONDITION', (s, args) => classForm(s, args, true));
  }

  save(ref: Ref, live: (word: Word) => boolean) {
    const installed = new Map<Word, Word[]>();
    for (const [name, handles] of this.installed)
      installed.set(name, handles.filter(live));
    return state().write({ unbound: this.unbound, definitions: this.definitions, installed }, ref);
  }

  restore(data: unknown, read: Read) {
    const saved = state().read(data, read);
    this.unbound = saved.unbound;
    replace(this.definitions, saved.definitions);
    replace(this.installed, saved.installed);
    this.layouts.clear();
  }

  close(): void {
    this.release();
    this.definitions.clear();
    this.layouts.clear();
    this.installed.clear();
  }

  private *roots() {
    yield this.unbound;
    for (const layout of this.layouts.values()) if (layout.locals !== undefined) yield layout.locals;
    for (const [name, d] of this.definitions) {
      yield name;
      yield* definitionEdges(d);
    }
  }

  private register(name: Word, d: Definition) {
    this.definitions.set(name, d);
    // An ancestor may supply fields, defaults or a report to any descendant.
    this.layouts.clear();
    const w = this.world;
    const cls = w.types.requireClass(name);
    if (d.doc !== undefined) this.machine.documentation(cls, text(w.heap, d.doc));
    for (const method of this.installed.get(name) ?? []) this.methods.remove(method);
    const installed: Word[] = [];
    for (const [fn, { write, slot }] of d.access) {
      const specializers = write ? [w.types.requireClass(w.t), cls] : [cls];
      installed.push(this.methods.builtin(fn, specializers, (write ? this.writer : this.reader)(slot)));
    }
    this.installed.set(name, installed);
  }

  private lineage(name: Word, parents?: Word[]) {
    const result: Definition[] = [];
    for (const type of this.world.types.precedence(name, parents)) {
      if (parents && type === name) continue; // exclude the definition being replaced
      const d = this.definitions.get(type);
      if (d) result.push(d);
    }
    return result;
  }

  private layout(name: Word): ConditionLayout {
    const current = this.layouts.get(name);
    if (current) return current;
    const lineage = this.lineage(name);
    const layout = { ...fields(lineage), report: lineage.find(d => d.report !== undefined)?.report };
    this.layouts.set(name, layout);
    return layout;
  }

  /** A default can install another condition definition and collect before
   * the outer constructor has evaluated its remaining lexical closures. */
  private initializing<T>(layout: Fields, run: () => T): T {
    const release = this.world.heap.roots(() => fieldEdges(layout));
    try { return run(); } finally { release(); }
  }

  private install([name, bases, specs, ...options]: Word[]): Word {
    const w = this.world, h = w.heap;
    const symbol = (x: Word) => {
      if (h.kind(x) !== 'symbol') typeFault(w, x, 'SYMBOL', 'expected condition symbol');
      return x;
    };
    symbol(name);
    const parents = unpack(w, bases);
    const root = w.cl('CONDITION');
    if (!parents.length) parents.push(root);
    for (const base of parents)
      if (!w.types.derives(symbol(base), root)) fault('unknown condition parent');
    const d = decodeDefinition(w, specs, options, true);
    return h.scope(keep => {
      // A redeclared shared slot has fresh storage but can inherit its
      // initializer. Evaluate once, in the definition's dynamic environment.
      const effective = fields([d, ...this.lineage(name, parents)]);
      this.initializing(effective, () => {
        for (const slot of effective.slots.values()) {
          if (!slot.shared || !d.slots.has(slot.name) || slot.init === undefined) continue;
          const value = keep(this.machine.call(slot.init, [])[0] ?? w.nil);
          checkSlot(w, slot, value, 'invalid condition slot value');
          slot.shared.value = value;
        }
      });
      w.types.define(name, parents);
      w.types.ensureClass(name, w.cl('STANDARD-CLASS'));
      this.register(name, d);
      return name;
    });
  }

  className(cls: Word) {
    const w = this.world, name = w.types.className(cls);
    if (name !== undefined && w.types.derives(name, w.cl('CONDITION'))) return name;
  }

  of(condition: Word): ConditionLayout | undefined {
    const w = this.world, name = w.types.of(condition);
    return this.layouts.get(name) ?? (w.types.derives(name, w.cl('CONDITION')) ? this.layout(name) : undefined);
  }

  /** Only the names survive with an older instance. A singleton order
   * fits in the descriptor word itself, an empty order needs no word. */
  private header(name: Word, layout: ConditionLayout) {
    if (!layout.size) return [name];
    if (layout.locals === undefined) {
      const names = slotNames(layout, true);
      layout.locals = names.length === 1 ? names[0] : this.world.heap.allocate('vector', names);
    }
    return [name, layout.locals];
  }

  allocate(name: Word) {
    const layout = this.layout(name), data = this.header(name, layout);
    for (let i = 0; i < layout.size; i++) data.push(this.unbound);
    return this.world.heap.allocate('record', data);
  }

  private offset(condition: Word, key: Word, layout: ConditionLayout) {
    const h = this.world.heap;
    if (h.length(condition) === 1) return;
    const order = h.get(condition, 1);
    if (order === layout.locals) {
      const slot = layout.slots.get(key);
      if (slot) return slot.index + 2;
    } else if (h.length(condition) === 3) {
      if (order === key) return 2;
    } else {
      // Only a historical order needs a search. A newly added slot can
      // exist in the current definition but have no local storage here.
      for (let i = 0; i < h.length(order); i++) if (h.get(order, i) === key) return i + 2;
    }
  }

  read(condition: Word, key: Word, layout = this.of(condition)): Word | undefined {
    if (!layout) return;
    const shared = layout.slots.get(key)?.shared;
    if (shared) return shared.value;
    const index = this.offset(condition, key, layout);
    if (index === undefined) return;
    const value = this.world.heap.get(condition, index);
    return value === this.unbound ? undefined : value;
  }

  private bound(condition: Word, key: Word): Word {
    const layout = this.of(condition);
    if (!layout?.slots.has(key)) fault('missing condition slot');
    const value = this.read(condition, key, layout);
    if (value === undefined)
      fault('unbound condition slot', 'UNBOUND-SLOT', { NAME: key, INSTANCE: condition });
    return value;
  }

  write(condition: Word, key: Word, value: Word | undefined, layout = this.of(condition)): Word {
    if (!layout) fault('missing condition slot');
    const slot = layout.slots.get(key);
    if (slot && value !== undefined) checkSlot(this.world, slot, value, 'invalid condition slot value');
    if (slot?.shared) slot.shared.value = value;
    else {
      const index = this.offset(condition, key, layout);
      if (index === undefined) fault('missing condition slot');
      this.world.heap.set(condition, index, value ?? this.unbound);
    }
    return value ?? condition;
  }

  slot(condition: Word, name: string): Word | undefined {
    const w = this.world;
    return this.read(condition, w.keyword(name));
  }

  report(condition: Word): Word | undefined {
    return this.of(condition)?.report;
  }

  // Keep only the most specific direct parents, in declared order.
  // An unrelated user subclass might add slots, reports or initializers.
  private intersection(terms: Set<Word>) {
    const w = this.world, names = [...terms];
    const parents = names.filter(base => !names.some(x => x !== base && w.types.derives(x, base)));
    if (parents.length === 1) return parents[0];
    const known = w.types.findDerived(parents, name =>
      w.symbol(name).home === undefined && !this.definitions.has(name) && w.types.findClass(name) !== undefined);
    if (known !== undefined) return known;
    const name = w.uninterned('CONDITION-INTERSECTION');
    w.types.define(name, parents);
    w.types.ensureClass(name, w.cl('STANDARD-CLASS'));
    return name;
  }

  private construct(spec: Word, create: (name: Word) => Word) {
    const w = this.world, h = w.heap;
    const nominal = (x: Word) => h.kind(x) === 'symbol' && w.types.derives(x, w.cl('CONDITION'));
    if (nominal(spec)) return create(spec);
    return w.types.withType(spec, (type, contains) => {
      const pending: Type[] = [type], parents = new Set<Word>();
      let candidate: Word | undefined, conjunction = true;
      while (pending.length) {
        const part = pending.pop()!;
        if (part.kind === 'name' && nominal(part.name)) {
          const answer = subset(w, part, type, contains);
          if (answer === 'yes') return create(part.name);
          if (answer === 'unknown') candidate ??= part.name;
          parents.add(part.name);
        } else if (part.kind === 'and' || part.kind === 'or') {
          if (part.kind === 'or') conjunction = false;
          // Traverse nested aliases in source order even when the
          // leftmost term itself expands to a compound constraint.
          for (let i = part.terms.length - 1; i >= 0; --i) pending.push(part.terms[i]);
        } else if (part.kind !== 'satisfies') conjunction = false;
      }
      if (conjunction && parents.size > 1) candidate = this.intersection(parents);
      if (candidate === undefined) typeFault(w, spec, 'SYMBOL', 'expected a condition type');
      // SATISFIES may read slots. Test only the fully initialized record.
      const result = create(candidate);
      if (!contains(result, type))
        typeFault(w, result, spec, 'constructed condition does not match its requested type');
      return result;
    });
  }

  make(spec: Word, initargs: Word[]): Word {
    const w = this.world, h = w.heap;
    return h.scope(keep => {
      keep(spec);
      for (const arg of initargs) keep(arg);
      return this.construct(spec, name => {
        const layout = this.layout(name);
        const supplied = parseKeywords(w, initargs, 0, layout.initargs);
        const evaluate = (fn: Word) => keep(this.machine.call(fn, [])[0] ?? w.nil);
        const data = this.header(name, layout);
        if (layout.locals !== undefined) keep(layout.locals);
        this.initializing(layout, () => {
          for (const [arg, init] of layout.defaults)
            if (!supplied.has(arg)) supplied.set(arg, evaluate(init));
          for (const slot of layout.slots.values()) {
            let value = suppliedValue(slot, supplied);
            if (value === undefined && !slot.shared && slot.init !== undefined) value = evaluate(slot.init);
            if (value !== undefined) checkSlot(w, slot, value, 'invalid condition slot value');
            if (!slot.shared) data.push(value ?? this.unbound);
            else if (value !== undefined) slot.shared.value = value;
          }
        });
        return keep(h.allocate('record', data));
      });
    });
  }
}

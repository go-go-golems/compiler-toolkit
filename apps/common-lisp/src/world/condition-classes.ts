import { text } from './array-text.ts';
import { classForm, decodeDefinition, definition, fields, type Definition, type Slot } from './class-forms.ts';
import type { MacroRuntime } from './expand.ts';
import { fault, typeFault } from './faults.ts';
import type { MethodTable } from './generics.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import type { Machine } from './machine.ts';
import { unpack } from './list.ts';
import type { World } from './world.ts';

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

/** Condition records store [type, slot-name, value, ...]. Class slots live
 * with the defining class, so inheriting instances share the same storage. */
export class ConditionClasses {
  private readonly world: World;
  private readonly machine: Machine;
  private readonly definitions = new Map<Word, Definition>();
  private readonly methods: MethodTable;
  private readonly installed = new Map<Word, Word[]>();
  private readonly release: () => void;
  private readonly unbound: Word;

  constructor(world: World, machine: Machine, macros: MacroRuntime, methods: MethodTable) {
    this.methods = methods;
    this.world = world;
    this.machine = machine;
    this.unbound = world.uninterned('UNBOUND-SLOT');
    this.release = world.heap.roots(() => this.roots());
    const { nil } = world;
    for (const [name, fields] of standardSlots) {
      const d = definition();
      for (const field of fields) {
        const slot = world.keyword(field);
        d.slots.set(slot, { name: slot, keys: [slot] });
        d.access.set(world.cl(name + '-' + field), { write: false, slot });
      }
      if (name === 'SIMPLE-CONDITION')
        d.defaults.set(world.keyword('FORMAT-ARGUMENTS'), machine.procedure(() => [nil]));
      this.register(world.cl(name), d);
    }
    machine.define('MAKE-CONDITION', [1], ([name, ...args]) => [this.make(name, args)]);
    machine.define('CTK:INSTALL-CONDITION', [3], args => [this.install(args)]);
    macros.macro('DEFINE-CONDITION', (s, args) => classForm(s, args, true));
  }

  close(): void {
    this.release();
    this.definitions.clear();
  }

  private *roots() {
    yield this.unbound;
    for (const [name, d] of this.definitions) {
      yield name;
      yield* d.access.keys();
      yield* d.defaults.keys();
      if (d.report !== undefined) yield d.report;
      if (d.doc !== undefined) yield d.doc;
      yield* d.defaults.values();
      for (const slot of d.slots.values()) {
        yield slot.name;
        yield* slot.keys;
        if (slot.init !== undefined) yield slot.init;
        if (slot.type !== undefined) yield slot.type;
        if (slot.doc !== undefined) yield slot.doc;
        if (slot.shared?.value !== undefined) yield slot.shared.value;
      }
    }
  }

  private register(name: Word, d: Definition) {
    this.definitions.set(name, d);
    const w = this.world;
    const cls = w.types.requireClass(name);
    if (d.doc !== undefined) this.machine.documentation(cls, text(w.heap, d.doc));
    for (const method of this.installed.get(name) ?? []) this.methods.remove(method);
    const installed: Word[] = [];
    for (const [fn, { write, slot }] of d.access) {
      const specializers = write ? [w.types.requireClass(w.t), cls] : [cls];
      installed.push(this.methods.builtin(fn, specializers, args => {
        const obj = args[write ? 1 : 0], lineage = this.lineage(w.types.of(obj));
        if (write) return [this.write(obj, slot, args[0], lineage)];
        return [this.bound(obj, slot, lineage)];
      }, { captures: [slot] }));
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
      for (const slot of d.slots.values()) {
        if (!slot.shared) continue;
        const declarations = effective.get(slot.name)!;
        const init = declarations.find(decl => decl.init !== undefined)?.init;
        if (init === undefined) continue;
        const value = keep(this.machine.call(init, [])[0] ?? w.nil);
        for (const decl of declarations) this.check(decl, value);
        slot.shared.value = value;
      }
      w.types.define(name, parents);
      w.types.ensureClass(name, w.cl('STANDARD-CLASS'));
      this.register(name, d);
      return name;
    });
  }

  /** Look up a slot by symbol even for an inherited accessor. Redefining a
   * slot in the child keeps its inherited readers, keys and missing initform. */
  names(condition: Word, localOnly = false): Word[] | undefined {
    const w = this.world;
    const name = w.types.of(condition);
    if (w.types.derives(name, w.cl('CONDITION'))) return this.keys(name, localOnly);
  }

  private keys(name: Word, localOnly: boolean) {
    const result: Word[] = [];
    for (const [key, [slot]] of fields(this.lineage(name)))
      if (!localOnly || !slot.shared) result.push(key);
    return result;
  }

  allocate(name: Word) {
    const data = [name];
    for (const key of this.keys(name, true)) data.push(key, this.unbound);
    return this.world.heap.allocate('record', data);
  }

  read(condition: Word, key: Word, lineage = this.lineage(this.world.types.of(condition))): Word | undefined {
    const h = this.world.heap;
    for (const d of lineage) {
      const slot = d.slots.get(key);
      if (!slot) continue;
      if (slot.shared) return slot.shared.value;
      break;
    }
    for (let i = 1; i < h.length(condition); i += 2) {
      if (h.get(condition, i) !== key) continue;
      const value = h.get(condition, i + 1);
      return value === this.unbound ? undefined : value;
    }
  }

  private check(slot: Slot, value: Word) {
    if (slot.type !== undefined && !this.world.types.matches(value, slot.type))
      typeFault(this.world, value, slot.type, 'invalid condition slot value');
  }

  private bound(condition: Word, key: Word, lineage: Definition[]): Word {
    if (!lineage.some(d => d.slots.has(key))) fault('missing condition slot');
    const value = this.read(condition, key, lineage);
    if (value === undefined)
      fault('unbound condition slot', 'UNBOUND-SLOT', { NAME: key, INSTANCE: condition });
    return value;
  }

  write(condition: Word, key: Word, value: Word | undefined, lineage = this.lineage(this.world.types.of(condition))): Word {
    const h = this.world.heap;
    let actual: Slot | undefined;
    for (const d of lineage) {
      const slot = d.slots.get(key);
      if (slot) {
        actual ??= slot;
        if (value !== undefined) this.check(slot, value);
      }
    }
    if (actual?.shared) {
      actual.shared.value = value;
      return value ?? condition;
    }
    for (let i = 1; i < h.length(condition); i += 2) {
      if (h.get(condition, i) !== key) continue;
      h.set(condition, i + 1, value ?? this.unbound);
      return value ?? condition;
    }
    fault('missing condition slot');
  }

  slot(condition: Word, name: string): Word | undefined {
    const w = this.world;
    return this.read(condition, w.keyword(name));
  }

  report(condition: Word): Word | undefined {
    for (const d of this.lineage(this.world.types.of(condition)))
      if (d.report !== undefined) return d.report;
  }

  private selectClass(spec: Word): { name: Word, check: boolean } {
    const w = this.world, h = w.heap;
    const nominal = (x: Word) => h.kind(x) === 'symbol' && w.types.derives(x, w.cl('CONDITION'));
    if (nominal(spec)) return { name: spec, check: false };
    // Prefer a class known to satisfy the whole constraint. A predicate may
    // read a slot, so delay uncertain membership until after initialization.
    return h.scope(keep => {
      const pending = [spec];
      let candidate: Word | undefined;
      for (const raw of pending) {
        const part = w.types.expanded(raw, keep);
        if (nominal(part)) {
          const answer = w.types.subtype(part, spec);
          if (answer === 'yes') return { name: part, check: false };
          if (answer === 'unknown') candidate ??= part;
        }
        if (h.kind(part) === 'pair') {
          const [op, ...args] = unpack(w, part);
          if (op === w.cl('OR') || op === w.cl('AND')) pending.push(...args);
        }
      }
      if (candidate !== undefined) return { name: candidate, check: true };
      typeFault(w, spec, 'SYMBOL', 'expected a condition type');
    });
  }

  make(spec: Word, initargs: Word[]): Word {
    const w = this.world, h = w.heap;
    return h.scope(keep => {
      keep(spec);
      for (const arg of initargs) keep(arg);
      const { name, check } = this.selectClass(spec), lineage = this.lineage(name);
      const effective = fields(lineage);
      const keys = [...effective.values()].flatMap(declarations => declarations.flatMap(d => d.keys));
      const supplied = parseKeywords(w, initargs, 0, keys);
      const evaluate = (fn: Word) => keep(this.machine.call(fn, [])[0] ?? w.nil);
      for (const d of lineage)
        for (const [arg, init] of d.defaults)
          if (!supplied.has(arg)) supplied.set(arg, evaluate(init));

      const data = [name];
      for (const [key, declarations] of effective) {
        const actual = declarations[0];
        let value: Word | undefined;
        for (const [arg, x] of supplied)
          if (declarations.some(d => d.keys.includes(arg))) { value = x; break; }
        if (value === undefined && !actual.shared) {
          const init = declarations.find(d => d.init !== undefined)?.init;
          if (init !== undefined) value = evaluate(init);
        }
        if (value !== undefined) {
          for (const decl of declarations) this.check(decl, value);
          if (actual.shared) actual.shared.value = value;
        }
        if (!actual.shared) data.push(key, value ?? this.unbound);
      }
      const result = keep(h.allocate('record', data));
      if (check && !w.types.matches(result, spec))
        typeFault(w, result, spec, 'constructed condition does not match its requested type');
      return result;
    });
  }
}

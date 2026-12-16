import { text } from './array-text.ts';
import { checkSlot, classForm, decodeDefinition, slotNames, suppliedValue, type Effective } from './class-forms.ts';
import { added, Layouts, type Layout } from './class-layouts.ts';
import type { ConditionClasses } from './condition-classes.ts';
import type { MacroRuntime } from './expand.ts';
import { fault, typeFault } from './faults.ts';
import type { MethodTable } from './generics.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import { list, unpack } from './list.ts';
import type { Machine } from './machine.ts';
import { checked } from './primitives.ts';
import type { World } from './world.ts';

type Operation = 'SLOT-EXISTS-P' | 'SLOT-BOUNDP' | 'SLOT-VALUE' | 'SLOT-MAKUNBOUND' | 'SETF';
const update = 'UPDATE-INSTANCE-FOR-REDEFINED-CLASS';
const change = 'UPDATE-INSTANCE-FOR-DIFFERENT-CLASS';

/** Session-level operations. Storage is independent of the generic method
 * protocol so the same public slot functions work for existing records. */
export class Classes {
  private readonly w: World;
  private readonly machine: Machine;
  private readonly methods: MethodTable;
  readonly layouts: Layouts;
  private readonly reader: (slot: Word) => Word;
  private readonly writer: (slot: Word) => Word;
  private readonly updating = new Set<Word>();
  private readonly conditions: ConditionClasses;

  constructor(w: World, machine: Machine, macros: MacroRuntime, methods: MethodTable, conditions: ConditionClasses) {
    this.conditions = conditions;
    this.w = w;
    this.machine = machine;
    this.methods = methods;
    this.layouts = new Layouts(w);
    this.reader = machine.binder((slot, [obj]) => [this.access('SLOT-VALUE', obj, slot)], 'CLASS-READER');
    this.writer = machine.binder((slot, [v, obj]) => [this.access('SETF', obj, slot, v)], 'CLASS-WRITER');
    macros.macro('DEFCLASS', (s, args) => classForm(s, args, false));
    machine.define('CTK:DECLARE-CLASS', 2, ([name, supers]) =>
      [w.types.findClass(name) ?? w.types.defineStandard(name, unpack(w, supers))]);
    machine.define('CTK:INSTALL-CLASS', [3], args => [this.define(args)]);
    for (const op of ['WITH-SLOTS', 'WITH-ACCESSORS']) {
      macros.macro(op, (s, args) => {
        if (args.length < 2) fault(op + ' expects bindings and an instance');
        const [specs, expression, ...body] = args, temp = s.fresh('INSTANCE');
        const slots = op === 'WITH-SLOTS';
        const bindings = s.items(specs).map(spec => {
          const pair = slots && w.heap.kind(spec) === 'symbol' ? [spec, spec] : s.items(spec);
          if (pair.length !== 2 || pair.some(x => w.heap.kind(x) !== 'symbol')) fault('invalid ' + op + ' binding');
          const [name, target] = pair;
          return s.list(name, slots ? s.call('SLOT-VALUE', temp, s.quote(target)) : s.list(target, temp));
        });
        return s.call('LET', s.list(s.list(temp, expression)), s.call('SYMBOL-MACROLET', s.list(...bindings), ...body));
      });
    }
    for (const op of ['SLOT-VALUE', 'SLOT-BOUNDP', 'SLOT-EXISTS-P', 'SLOT-MAKUNBOUND'] as const)
      machine.define(op, 2, ([obj, key]) => [this.access(op, obj, key)]);
    machine.install(w.setter(w.cl('SLOT-VALUE')), checked('(SETF SLOT-VALUE)', 3,
      ([value, obj, key]) => [this.access('SETF', obj, key, value)]));
    this.installProtocol();
  }

  close() { this.layouts.close(); }

  private define([name, parents, specs, ...options]: Word[]) {
    const { w, methods, layouts, machine } = this;
    const d = decodeDefinition(w, specs, options, false);
    const cls = w.types.defineStandard(name, unpack(w, parents));
    const descriptor = layouts.define(cls, d, fn => machine.call(fn, [])[0] ?? w.nil,
      current => { methods.call(w.cl('MAKE-INSTANCES-OBSOLETE'), [current]); });
    machine.documentation(cls, d.doc === undefined ? null : text(w.heap, d.doc));
    for (const method of descriptor.methods) methods.remove(method);
    descriptor.methods = [];
    for (const [fn, { slot, write }] of d.access) {
      const specializers = write ? [w.types.requireClass(w.t), cls] : [cls];
      const method = methods.builtin(fn, specializers, (write ? this.writer : this.reader)(slot));
      descriptor.methods.push(method);
    }
    return cls;
  }

  slotNames(obj: Word, localOnly = false): Word[] {
    const layout = this.ensure(obj) ?? this.conditions.of(obj);
    return layout ? slotNames(layout, localOnly) : this.w.structures.of(obj)?.fields.map(f => f.name) ?? [];
  }

  private access(op: Operation, obj: Word, key: Word, value?: Word): Word {
    const { w, layouts, methods, conditions } = this;
    if (w.heap.kind(key) !== 'symbol') typeFault(w, key, 'SYMBOL', 'expected a slot name');
    const layout = this.ensure(obj);
    const shape = layout ? undefined : w.structures.of(obj);
    const condition = !layout && !shape ? conditions.of(obj) : undefined;
    const slot = (layout ?? condition)?.slots.get(key);
    const ordinal = shape?.fields.findIndex(f => f.name === key) ?? -1;
    const exists = slot !== undefined || ordinal >= 0;
    if (op === 'SLOT-EXISTS-P') return exists ? w.t : w.nil;
    if (!exists) {
      const args = [w.types.classOf(obj), obj, key, w.cl(op)];
      if (value !== undefined) args.push(value);
      const primary = methods.call(w.cl('SLOT-MISSING'), args)[0] ?? w.nil;
      if (op === 'SETF') return value!;
      if (op === 'SLOT-MAKUNBOUND') return obj;
      return op === 'SLOT-BOUNDP' && primary !== w.nil ? w.t : primary;
    }
    if (shape) {
      if (op === 'SLOT-BOUNDP') return w.t;
      if (op === 'SLOT-MAKUNBOUND') fault('cannot unbind a structure slot', 'ERROR');
      return w.structures.access(shape, w.heap.integer(BigInt(ordinal)), obj, value);
    }
    if (op === 'SETF' || op === 'SLOT-MAKUNBOUND') {
      if (layout) this.assign(obj, slot!, value);
      else conditions.write(obj, key, value, condition);
      return value ?? obj;
    }
    const found = layout ? layouts.read(obj, slot!) : conditions.read(obj, key, condition);
    if (op === 'SLOT-BOUNDP') return found === undefined ? w.nil : w.t;
    return found ?? methods.call(w.cl('SLOT-UNBOUND'), [w.types.classOf(obj), obj, key])[0] ?? w.nil;
  }

  private assign(obj: Word, slot: Effective, value?: Word) {
    if (value !== undefined && slot.types.length) {
      // SATISFIES may run Lisp, including CHANGE-CLASS or a lazy migration.
      // Only an unchanged slot can authorize a store by this offset.
      checkSlot(this.w, slot, value);
      if (this.require(obj).slots.get(slot.name) !== slot) {
        this.access('SETF', obj, slot.name, value);
        return;
      }
    }
    this.layouts.write(obj, slot, value);
  }

  private installProtocol() {
    const { w, methods, layouts } = this;
    const cls = (name: string) => w.types.requireClass(w.cl(name));
    const any = cls('T'), symbol = cls('SYMBOL'), standard = cls('STANDARD-CLASS'), obj = cls('STANDARD-OBJECT');
    const install = (op: string, types: Word[], body: (args: Word[]) => Word[], rest = true) =>
      methods.builtin(w.cl(op), types, body, { rest, initargs: rest });
    install('SLOT-UNBOUND', [any, any, any], ([, instance, name]) =>
      fault('unbound slot ' + w.symbol(name).name, 'UNBOUND-SLOT', { NAME: name, INSTANCE: instance }), false);
    methods.builtin(w.cl('SLOT-MISSING'), [any, any, any, any], ([, , name]) =>
      fault('missing slot ' + w.symbol(name).name, 'ERROR'), { optional: 1 });
    install('MAKE-INSTANCE', [symbol], ([name, ...args]) =>
      methods.call(w.cl('MAKE-INSTANCE'), [w.types.requireClass(name), ...args]));
    install('MAKE-INSTANCE', [standard], ([c, ...args]) => [this.make(c, args)]);
    install('ALLOCATE-INSTANCE', [standard], ([c]) => {
      const name = this.conditions.className(c);
      return [name === undefined ? layouts.allocate(c) : this.conditions.allocate(name)];
    });
    install('INITIALIZE-INSTANCE', [obj], ([x, ...args]) => {
      methods.call(w.cl('SHARED-INITIALIZE'), [x, w.t, ...args]);
      return [x];
    });
    install('REINITIALIZE-INSTANCE', [obj], ([x, ...args]) =>
      this.initialize(x, w.nil, args, 'REINITIALIZE-INSTANCE', [x]));
    install('SHARED-INITIALIZE', [obj, any], ([x, selection, ...args]) => [this.shared(x, selection, args)]);
    install('MAKE-INSTANCES-OBSOLETE', [symbol], ([name]) =>
      methods.call(w.cl('MAKE-INSTANCES-OBSOLETE'), [w.types.requireClass(name)]), false);
    install('MAKE-INSTANCES-OBSOLETE', [standard], ([c]) => { layouts.obsolete(c); return [c]; }, false);
    install(update, [obj, any, any, any], ([x, added, gone, plist, ...args]) =>
      this.initialize(x, added, args, update, [x, added, gone, plist]));
    install('CHANGE-CLASS', [any, symbol], ([x, name, ...args]) =>
      methods.call(w.cl('CHANGE-CLASS'), [x, w.types.requireClass(name), ...args]));
    install('CHANGE-CLASS', [obj, standard], ([x, c, ...args]) => [this.change(x, c, args)]);
    install(change, [obj, obj], ([old, x, ...args]) => w.heap.scope(keep => {
      const names = keep(list(w.heap, added(this.require(old), this.require(x))));
      return this.initialize(x, names, args, change, [old, x]);
    }));
  }

  /** Keep the argument packet intact, including duplicates. Only the
   * validation pass and the slot projection use leftmost keyword lookup. */
  private validate(layout: Layout, args: Word[], participants: [string, Word[]][]) {
    const recognized = new Set(layout.initargs);
    let open = false;
    for (const [name, required] of participants) {
      const keys = this.methods.keywords(this.w.cl(name), required);
      if (!keys) { open = true; break; }
      for (const key of keys) recognized.add(key);
    }
    parseKeywords(this.w, args, 0, [...recognized], open);
  }

  private make(cls: Word, args: Word[]) {
    const { w, methods, layouts, machine } = this;
    if (!layouts.has(cls)) {
      const name = this.conditions.className(cls);
      if (name !== undefined) return this.conditions.make(name, args);
      fault('cannot construct this class', 'ERROR');
    }
    return w.heap.scope(keep => {
      const layout = layouts.current(cls);
      keep(layout.owner);
      const supplied = parseKeywords(w, args, 0, [], true);
      for (const [key, fn] of layout.defaults)
        if (!supplied.has(key)) args.push(key, keep(machine.call(fn, [])[0] ?? w.nil));
      if (args.length) {
        // A private class-only witness lets method applicability be checked
        // before ALLOCATE-INSTANCE. No user method can observe this record.
        const probe = keep(w.heap.allocate('record', [w.types.instanceTag, cls]));
        this.validate(layout, args, [['ALLOCATE-INSTANCE', [cls]], ['INITIALIZE-INSTANCE', [probe]],
          ['SHARED-INITIALIZE', [probe, w.t]]]);
      }
      const obj = keep(methods.call(w.cl('ALLOCATE-INSTANCE'), [cls, ...args])[0] ?? w.nil);
      methods.call(w.cl('INITIALIZE-INSTANCE'), [obj, ...args]);
      return obj;
    });
  }

  private initialize(obj: Word, names: Word, args: Word[], method: string, required: Word[]) {
    const { w, methods } = this;
    if (args.length) this.validate(this.require(obj), args, [[method, required], ['SHARED-INITIALIZE', [obj, names]]]);
    methods.call(w.cl('SHARED-INITIALIZE'), [obj, names, ...args]);
    return [obj];
  }

  private shared(obj: Word, names: Word, args: Word[]) {
    const { w, layouts, machine } = this;
    const layout = this.require(obj), selected = names === w.t ? undefined : new Set(unpack(w, names));
    const supplied = parseKeywords(w, args, 0, [], true);
    return w.heap.scope(keep => {
      // Retain the original name and initarg plan across callbacks. Resolve
      // the current location and constraints at each individual assignment.
      keep(layout.owner);
      let current = layout;
      for (const slot of layout.slots.values()) {
        const value = suppliedValue(slot, supplied);
        if (value === undefined) continue;
        if (current === layout) this.assign(obj, slot, value);
        else this.access('SETF', obj, slot.name, value);
        if (current !== layout || slot.types.length) current = this.require(obj);
      }
      for (const original of layout.slots.values()) {
        if (selected && !selected.has(original.name)) continue;
        const slot = current === layout ? original : current.slots.get(original.name);
        if (slot?.init === undefined || layouts.read(obj, slot) !== undefined) continue;
        const value = keep(machine.call(slot.init, [])[0] ?? w.nil);
        this.access('SETF', obj, original.name, value);
        current = this.require(obj);
      }
      return obj;
    });
  }

  private require(obj: Word): Layout {
    const layout = this.ensure(obj);
    if (!layout) typeFault(this.w, obj, 'STANDARD-OBJECT', 'expected a standard instance');
    return layout;
  }

  /** Publish each replacement before calling Lisp. A hook can reenter the
   * object while another version is still queued for the same instance. */
  private ensure(obj: Word) {
    const { layouts, methods, w } = this, h = w.heap;
    let old = layouts.of(obj);
    if (!old || this.updating.has(obj)) return old;
    let next = layouts.next(old);
    while (next) {
      this.updating.add(obj);
      try {
        const previous = old, revision = next;
        h.scope(keep => {
          const gone: Word[] = [], properties: Word[] = [];
          for (const slot of previous.slots.values()) {
            if (slot.shared) continue;
            const target = revision.slots.get(slot.name);
            if (target && !target.shared) continue;
            gone.push(slot.name);
            const value = layouts.read(obj, slot);
            if (value !== undefined) properties.push(slot.name, value);
          }
          const args = [obj, keep(list(h, added(previous, revision))), keep(list(h, gone)), keep(list(h, properties))];
          layouts.move(obj, previous, revision);
          methods.call(w.cl(update), args);
        });
      } finally { this.updating.delete(obj); }
      old = layouts.of(obj)!;
      next = layouts.next(old);
    }
    return old;
  }

  private change(obj: Word, cls: Word, args: Word[]) {
    const { w, methods, layouts } = this, h = w.heap;
    return h.scope(keep => {
      const from = this.require(obj), to = layouts.current(cls);
      const previous = keep(h.allocate('record', [w.types.instanceTag, h.get(obj, 1), from.owner, h.get(obj, 3)]));
      layouts.move(obj, from, to);
      methods.call(w.cl(change), [previous, obj, ...args]);
      return obj;
    });
  }
}

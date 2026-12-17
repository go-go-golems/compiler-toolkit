import * as wire from './wire.ts';
import { arrayDimension, arrayDimensionLimit, arrayInfo, checkElement, makeArray, rowMajorRef, rowMajorSet, type Element } from './arrays.ts';
import { index } from './bounds.ts';
import type { MacroRuntime } from './expand.ts';
import { fault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import { list, unpack } from './list.ts';
import type { Machine } from './machine.ts';
import { structureDefinition } from './structure-macros.ts';
import type { World } from './world.ts';

/** Ordinary records start with their nominal type and class identity.
 * Neither word is a data slot for graph traversal, printing or relocation. */
export const structureStart = 2;
type Slot = {
  name: Word; keyword: Word; owner: Word; type: Word; fixed: boolean; init: Word; offset: number;
};
type Shape = 'record' | 'list' | Element;
export type Definition = {
  name: Word; identity: Word; shape: Shape; width: number; markers: Map<number, Word>;
  readers: Set<Word>; fields: Slot[]; lineage: Word[];
  standard: Word; constructorFn: Word; published: boolean;
  printer: Word; depth: boolean;
};

const { flag, id, value } = wire;
const slot = wire.row<Slot>({
  name: value, keyword: value, owner: value, type: value, fixed: flag, init: value, offset: id,
});
const layouts = wire.entries(value, wire.row<Definition>({
  name: value, identity: value, shape: wire.oneOf('record', 'list', 'T', 'BIT', 'NIL', 'CHARACTER', 'OCTET'),
  width: id, markers: wire.entries(id, value), readers: wire.unique(value), fields: wire.list(slot),
  lineage: wire.list(value), standard: value, constructorFn: value, published: flag, printer: value, depth: flag,
}));

/** Layout metadata is world-local. Generated functions use symbolic names
 * plus field ordinals, so a compiled definition needs no source heap handles. */
export class Structures {
  private readonly world: World;
  private readonly definitions = new Map<Word, Definition>();

  constructor(world: World) {
    this.world = world;
    world.heap.worldRoots(() => this.roots());
  }

  save(ref: wire.Ref) { return layouts.write(this.definitions, ref); }

  restore(data: unknown, read: wire.Read) {
    const definitions = layouts.read(data, read);
    for (const [name, d] of definitions) {
      if (d.name !== name || d.width >= arrayDimensionLimit || d.fields.some(f => f.offset >= d.width)
          || [...d.markers.keys()].some(offset => offset >= d.width))
        throw Error('invalid structure layout in image');
    }
    wire.replace(this.definitions, definitions);
  }

  private *roots() {
    for (const d of this.definitions.values()) {
      yield d.name; yield d.identity; yield d.standard; yield d.constructorFn; yield d.printer;
      yield* d.readers; yield* d.lineage;
      for (const f of d.fields) { yield f.name; yield f.type; yield f.keyword; yield f.init; }
    }
  }

  get(name: Word) { return this.definitions.get(name); }

  require(name: Word) {
    return this.get(name) ?? fault('unknown structure ' + this.world.symbol(name).name);
  }

  of(instance: Word): Definition | undefined {
    const h = this.world.heap;
    if (h.kind(instance) !== 'record' || h.length(instance) < structureStart) return;
    const d = this.get(h.get(instance, 0));
    if (d?.shape === 'record' && d.identity === h.get(instance, 1)) return d;
  }

  private shape(spec: Word): Shape {
    const w = this.world;
    if (spec === w.nil) return 'record';
    if (spec === w.cl('LIST')) return 'list';
    if (spec === w.cl('VECTOR')) return 'T';
    if (w.heap.kind(spec) === 'pair') {
      const parts = unpack(w, spec);
      if (parts[0] === w.cl('VECTOR') && parts.length === 2) return w.types.arrayElement(parts[1]);
    }
    fault('expected LIST, VECTOR or (VECTOR type) for structure storage');
  }

  install([name, include, typed, named, pad, specs, standard, constructorFn, printKey, printer, doc]: Word[]) {
    const w = this.world, h = w.heap, nil = w.nil;
    const shape = this.shape(typed);
    if (shape !== 'record') w.types.typeName(name);
    const parent = include === nil ? undefined : this.require(include);
    if (parent && parent.shape !== shape) fault('incompatible structure representations');
    const readers = new Set(parent?.readers), markers = new Map(parent?.markers);
    let width = (parent?.width ?? 0) + arrayDimension(w, pad);
    if (named !== nil) {
      if (h.kind(typed) === 'pair' && !w.types.matches(name, unpack(w, typed)[1]))
        fault('element type cannot store a structure name', 'SIMPLE-ERROR');
      markers.set(width++, name);
    }
    const fields = unpack(w, specs).map((spec, i) => {
      const [slot, reader, type, fixed, init] = unpack(w, spec);
      const inherited = parent?.fields[i];
      if (inherited) {
        if (inherited.name !== slot) fault('incompatible included slot layout');
        if (inherited.fixed && fixed === nil) fault('cannot make a read-only slot writable');
        if (inherited.type !== type && w.types.subtype(type, inherited.type) === 'no')
          fault('incompatible inherited slot type');
      }
      readers.add(reader);
      return { name: slot, keyword: w.keyword(w.symbol(slot).name), owner: inherited?.owner ?? name,
        type, fixed: fixed !== nil, init: init === nil && inherited ? inherited.init : init,
        offset: inherited?.offset ?? width++ };
    });
    if (parent && fields.length < parent.fields.length) fault('truncated included layout');
    if (width >= arrayDimensionLimit) fault('structure exceeds storage limit');
    const previous = this.get(name);
    if (previous && (previous.shape !== shape || previous.width !== width || previous.fields.length !== fields.length ||
        fields.some((f, i) => f.name !== previous.fields[i].name || f.offset !== previous.fields[i].offset)))
      fault('incompatible structure redefinition');
    if (shape === 'record') w.types.define(name, [parent?.name ?? w.cl('STRUCTURE-OBJECT')]);
    const identity = shape === 'record' ? w.types.ensureClass(name, w.cl('STRUCTURE-CLASS')) : nil;
    const lineage = [...parent?.lineage ?? [], name];
    this.definitions.set(name, {
      name, identity, shape, width, markers, readers, fields, lineage, standard, constructorFn, published: false,
      printer: printKey === nil ? parent?.printer ?? nil : printer,
      depth: printKey === nil ? parent?.depth ?? false : printKey === w.keyword('PRINT-FUNCTION'),
    });
    if (doc !== nil) {
      w.symbol(name).documentation('STRUCTURE').set(doc);
      if (shape === 'record') w.symbol(name).documentation('TYPE').set(doc);
    }
    return name;
  }

  check(field: Slot, value: Word) {
    const w = this.world;
    if (field.type !== w.t && !w.types.matches(value, field.type))
      typeFault(w, value, field.type, 'invalid structure slot value');
  }

  make(d: Definition, omitted: Word, values: Word[]) {
    const w = this.world, h = w.heap;
    if (values.length !== d.fields.length) fault('invalid structure constructor layout');
    // A bare BOA &AUX leaves the slot uninitialized. Its declaration
    // constrains a subsequent write, not the storage allocator's blank.
    const blanks = omitted === w.nil ? undefined :
      new Set(unpack(w, omitted).map(x => index(w, x, values.length)));
    for (const [i, field] of d.fields.entries()) {
      if (blanks?.has(i)) continue;
      // A reader's pending label is resolved and checked after #n= completes.
      if (h.kind(values[i]) !== 'cell') this.check(field, values[i]);
    }
    if (d.shape === 'record') return h.allocate('record', [d.name, d.identity, ...values]);
    if (d.shape === 'list') {
      const items = Array<Word>(d.width).fill(w.nil);
      for (const [i, name] of d.markers) items[i] = name;
      for (const [i, field] of d.fields.entries()) items[field.offset] = values[i];
      return list(h, items);
    }
    const v = makeArray(w, [d.width], d.shape);
    for (const [i, name] of d.markers) rowMajorSet(h, v, i, name);
    for (const [i, field] of d.fields.entries()) {
      if (blanks?.has(i)) continue;
      checkElement(w, d.shape, values[i]);
      rowMajorSet(h, v, field.offset, values[i]);
    }
    return v;
  }

  accepts(d: Definition, obj: Word) {
    const w = this.world, h = w.heap;
    if (d.shape === 'record') return this.of(obj)?.lineage.includes(d.name) === true;
    if (d.shape === 'list') {
      let tail = obj;
      for (let i = 0; i < d.width; i++) {
        if (h.kind(tail) !== 'pair' || d.markers.has(i) && h.get(tail, 0) !== d.markers.get(i)) return false;
        tail = h.get(tail, 1);
      }
      return tail === w.nil || h.kind(tail) === 'pair';
    }
    const a = arrayInfo(h, obj);
    if (!a || a.dimensions.length !== 1 || a.element !== d.shape || (a.fillPointer ?? a.totalSize) < d.width)
      return false;
    for (const [i, name] of d.markers) if (rowMajorRef(h, obj, i) !== name) return false;
    return true;
  }

  access(d: Definition, ordinal: Word, obj: Word, replacement?: Word) {
    const w = this.world, h = w.heap;
    if (!this.accepts(d, obj)) typeFault(w, obj, d.name, 'expected a ' + w.symbol(d.name).name + ' structure');
    const i = index(w, ordinal, d.fields.length);
    const f = (this.of(obj) ?? d).fields[i];
    if (replacement !== undefined) {
      if (f.fixed) fault('read-only structure slot');
      this.check(f, replacement);
    }
    let field = f.offset;
    if (d.shape === 'record') field += structureStart;
    else if (d.shape === 'list') {
      for (let j = 0; j < field; j++) obj = h.get(obj, 1);
      field = 0;
    } else {
      if (replacement === undefined) return rowMajorRef(h, obj, field);
      checkElement(w, d.shape, replacement);
      return rowMajorSet(h, obj, field, replacement);
    }
    if (replacement === undefined) return h.get(obj, field);
    h.set(obj, field, replacement);
    return replacement;
  }

  copy(obj: Word) {
    const w = this.world, h = w.heap;
    if (!this.of(obj)) typeFault(w, obj, 'STRUCTURE-OBJECT', 'expected a structure');
    return h.allocate('record', Array.from({ length: h.length(obj) }, (_, i) => h.get(obj, i)));
  }
}

export function installStructures(machine: Machine, macros: MacroRuntime) {
  const w = macros.world, layouts = w.structures;
  macros.macro('DEFSTRUCT', (s, args) => structureDefinition(machine, s, args));
  machine.define('CTK:INSTALL-STRUCTURE', 11, args => [layouts.install(args)]);
  machine.define('CTK:PUBLISH-CONSTRUCTOR', 2, ([name, fn]) => {
    const d = layouts.require(name);
    w.symbol(fn).function.set(d.constructorFn);
    d.published = true;
    return [fn];
  });
  machine.define('CTK:STRUCTURE-DEFAULT', 2, ([name, i]) => {
    const fields = layouts.require(name).fields;
    return machine.call(fields[index(w, i, fields.length)].init, []);
  });
  machine.define('CTK:MAKE-STRUCTURE', [2], ([name, omitted, ...values]) =>
    [layouts.make(layouts.require(name), omitted, values)]);
  machine.define('CTK:STRUCTURE-P', 2, ([name, obj]) => [layouts.accepts(layouts.require(name), obj) ? w.t : w.nil]);
  // A read executes no Lisp code. An invalid ordinal can still allocate
  // the expected type for the condition, so its operands must be roots.
  machine.define('CTK:STRUCTURE-REF', 3, ([name, i, obj]) => [layouts.access(layouts.require(name), i, obj)], 'allocate');
  machine.define('CTK:STRUCTURE-SET', 4, ([name, i, obj, value]) => [layouts.access(layouts.require(name), i, obj, value)]);
  machine.define('CTK:STRUCTURE-COPY', 2, ([name, obj]) => {
    const d = layouts.require(name);
    if (!layouts.accepts(d, obj)) typeFault(w, obj, name, 'wrong structure for copier');
    return d.shape === 'record' ? [layouts.copy(obj)] : machine.call(w.cl('COPY-SEQ'), [obj]);
  });
  machine.define('COPY-STRUCTURE', 1, ([obj]) => [layouts.copy(obj)]);
}

import { entries, list, optional, replace, row, value, type Read, type Ref } from './wire.ts';
import { fault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import type { World } from './world.ts';

const nominalState = row({
  marker: optional(value), tag: optional(value), parents: entries(value, list(value)),
  classes: entries(value, value), pending: entries(value, value),
});

/** An ordered direct-superclass relation supplies all constraints. Both
 * nominal types and detachable classes use CLHS 4.3.5.1 for a total order. */
function linearize(root: Word, bases: (node: Word) => readonly Word[]) {
  const remaining = new Set([root]), before = new Map<Word, Set<Word>>();
  const edges = new Map<Word, readonly Word[]>();
  for (const type of remaining) {
    let previous = type;
    const parents = bases(type);
    edges.set(type, parents);
    for (const base of parents) {
      remaining.add(base);
      const predecessors = before.get(base) ?? new Set<Word>();
      predecessors.add(previous);
      before.set(base, predecessors);
      previous = base;
    }
  }
  const result: Word[] = [];
  while (remaining.size) {
    let choice: Word | undefined = result.length || before.get(root)?.size ? undefined : root;
    // A tie is broken by the most recently emitted direct subclass.
    for (let i = result.length - 1; i >= 0 && choice === undefined; i--)
      choice = edges.get(result[i])!.find(b => remaining.has(b) && !before.get(b)?.size);
    if (choice === undefined) fault('inconsistent class precedence', 'ERROR');
    result.push(choice);
    remaining.delete(choice);
    // The local order also imposes a constraint between successive parents.
    for (const predecessors of before.values()) predecessors.delete(choice);
  }
  return result;
}

// The name STANDARD-GENERIC-FUNCTION describes the default callable class.
// Its instances are machine closures, and methods are dedicated records.
// Neither representation has extensible instance slots. STREAM does.
const standard = ['CLASS', 'STANDARD-CLASS', 'STRUCTURE-CLASS', 'BUILT-IN-CLASS', 'STANDARD-OBJECT', 'STREAM'];
// These finer predicates do not introduce independently specializable classes.
const classifiers = ['BOOLEAN', 'KEYWORD', 'STANDARD-CHAR', 'COMPILED-FUNCTION'];

/** A class record holds [metaclass name, reported name, private marker,
 * nominal key, direct bases]. A NIL key denotes a user class. Its parent
 * vector contains class identities even after FIND-CLASS has been cleared.
 * Built-in, condition and structure classes use existing nominal edges. */
export abstract class NominalTypes {
  protected readonly world: World;
  private marker?: Word;
  private tag?: Word;
  // The reader and package manager can use a bare world without allocating
  // any class metadata. Allocate each private identity on its first use.
  get instanceTag() { return this.tag ??= this.world.uninterned('STANDARD-INSTANCE'); }
  private get classMarker() { return this.marker ??= this.world.uninterned('CLASS-IDENTITY'); }
  private readonly parents = new Map<Word, Word[]>();
  private readonly classes = new Map<Word, Word>();
  private readonly orders = new Map<Word, readonly Word[]>();
  private readonly pending = new Map<Word, Word>();
  private readonly generics = new Set<Word>();

  saveTypes(ref: Ref, live: (word: Word) => boolean) {
    return nominalState.write({
      marker: this.marker, tag: this.tag, parents: this.parents, classes: this.classes, pending: new Map([...this.pending].filter(([, cls]) => live(cls))),
    }, ref);
  }

  restoreTypes(data: unknown, read: Read) {
    const state = nominalState.read(data, read);
    // The fresh kernel and the image share interned standard symbols.
    // User types may extend the graph. Direct built-in parents, including
    // their order in multiple inheritance, must agree with this runtime.
    for (const [name, bases] of this.parents) {
      const saved = state.parents.get(name);
      if (!saved || saved.length !== bases.length || bases.some((base, i) => base !== saved[i]))
        throw Error('incompatible built-in type hierarchy in image');
    }
    this.marker = state.marker;
    this.tag = state.tag;
    replace(this.parents, state.parents);
    replace(this.classes, state.classes);
    replace(this.pending, state.pending);
    this.orders.clear();
    // Generic function membership is re-established by the function owner.
    this.generics.clear();
    for (const cls of [...this.classes.values(), ...this.pending.values()])
      if (!this.isClass(cls)) throw Error('invalid class identity in image');
  }

  abstract of(value: Word): Word;

  protected generic(fn: Word) { return this.generics.has(fn); }
  registerGeneric(fn: Word) {
    this.generics.add(fn);
    return () => { this.generics.delete(fn); };
  }

  /** A standard class stores explicit parent identities. Revising those
   * edges can only affect previously computed orders containing this class.
   * Name and nominal edges can change through an absent intermediate name,
   * so edits to those tables still discard every cached order. */
  private changed(ancestor?: Word) {
    if (ancestor === undefined) this.orders.clear();
    else for (const [cls, order] of this.orders)
      if (order.includes(ancestor)) this.orders.delete(cls);
  }

  /** Passive even during marking. Never compute or republish an order here. */
  currentOrder(order: readonly Word[]) {
    return this.orders.get(order[0]) === order;
  }

  constructor(world: World) {
    this.world = world;
    world.heap.worldRoots(() => this.names());
    const group = (parent: string, ...children: string[]) => {
      const base = world.cl(parent);
      if (!this.parents.has(base)) this.parents.set(base, []);
      for (const child of children) {
        const name = world.cl(child);
        this.parents.set(name, [...this.parents.get(name) ?? [], base]);
      }
    };
    for (const op of ['DECLARATION', 'DYNAMIC-EXTENT', 'FTYPE', 'IGNORABLE', 'IGNORE', 'INLINE',
      'NOTINLINE', 'OPTIMIZE', 'SPECIAL', 'TYPE']) world.symbol(world.cl(op)).declaration = true;
    group('STANDARD-OBJECT', 'CLASS', 'STREAM', 'CONDITION', 'METHOD');
    group('METHOD', 'STANDARD-METHOD');
    group('GENERIC-FUNCTION', 'STANDARD-GENERIC-FUNCTION');
    group('FUNCTION', 'GENERIC-FUNCTION');
    group('CLASS', 'STRUCTURE-CLASS', 'STANDARD-CLASS', 'BUILT-IN-CLASS');
    group('NUMBER', 'REAL', 'COMPLEX');
    group('REAL', 'FLOAT', 'RATIONAL');
    group('RATIONAL', 'INTEGER', 'RATIO');
    group('INTEGER', 'FIXNUM', 'BIGNUM');
    group('FLOAT', 'SINGLE-FLOAT', 'DOUBLE-FLOAT');
    group('SYMBOL', 'KEYWORD', 'BOOLEAN');
    group('BOOLEAN', 'NULL');
    group('LIST', 'NULL', 'CONS');
    // Group order fixes the order of multiple direct superclasses.
    group('ARRAY', 'VECTOR', 'SIMPLE-ARRAY');
    group('SEQUENCE', 'LIST', 'VECTOR');
    group('VECTOR', 'SIMPLE-VECTOR', 'STRING', 'BIT-VECTOR');
    group('SIMPLE-ARRAY', 'SIMPLE-VECTOR', 'SIMPLE-STRING', 'SIMPLE-BIT-VECTOR');
    group('STRING', 'SIMPLE-STRING', 'BASE-STRING');
    group('SIMPLE-STRING', 'SIMPLE-BASE-STRING');
    group('BASE-STRING', 'SIMPLE-BASE-STRING');
    group('BIT-VECTOR', 'SIMPLE-BIT-VECTOR');
    group('CHARACTER', 'STANDARD-CHAR');
    group('FUNCTION', 'COMPILED-FUNCTION');
    group('STREAM', 'STRING-STREAM', 'FILE-STREAM', 'BROADCAST-STREAM', 'CONCATENATED-STREAM',
      'ECHO-STREAM', 'TWO-WAY-STREAM', 'SYNONYM-STREAM');
    group('PATHNAME', 'LOGICAL-PATHNAME');
    group('CONDITION', 'SIMPLE-CONDITION', 'SERIOUS-CONDITION', 'WARNING');
    group('SERIOUS-CONDITION', 'ERROR', 'STORAGE-CONDITION');
    group('SIMPLE-CONDITION', 'SIMPLE-ERROR', 'SIMPLE-WARNING', 'SIMPLE-TYPE-ERROR');
    group('WARNING', 'STYLE-WARNING', 'SIMPLE-WARNING');
    group('ERROR', 'ARITHMETIC-ERROR', 'CELL-ERROR', 'CONTROL-ERROR', 'FILE-ERROR',
      'PACKAGE-ERROR', 'PARSE-ERROR', 'PRINT-NOT-READABLE', 'PROGRAM-ERROR',
      'SIMPLE-ERROR', 'STREAM-ERROR', 'TYPE-ERROR');
    group('TYPE-ERROR', 'SIMPLE-TYPE-ERROR');
    group('CELL-ERROR', 'UNBOUND-SLOT', 'UNBOUND-VARIABLE', 'UNDEFINED-FUNCTION');
    group('PARSE-ERROR', 'READER-ERROR');
    group('STREAM-ERROR', 'END-OF-FILE', 'READER-ERROR');
    group('ARITHMETIC-ERROR', 'DIVISION-BY-ZERO', 'FLOATING-POINT-INEXACT',
      'FLOATING-POINT-INVALID-OPERATION', 'FLOATING-POINT-OVERFLOW', 'FLOATING-POINT-UNDERFLOW');
  }

  /** Bare Worlds used by the reader and unit loader need no class records.
   * Install the class objects before constructing system generic functions. */
  bootstrap() {
    const w = this.world;
    const names = new Set(this.parents.keys());
    for (const name of ['T', 'HASH-TABLE', 'PACKAGE', 'RANDOM-STATE', 'READTABLE', 'RESTART',
      'STRUCTURE-OBJECT', 'METHOD-COMBINATION', ...standard]) names.add(w.cl(name));
    for (const name of classifiers) names.delete(w.cl(name));
    for (const name of names) {
      if (this.classes.has(name)) continue;
      const meta = name === w.cl('STRUCTURE-OBJECT') || name === w.cl('RANDOM-STATE') ? 'STRUCTURE-CLASS'
        : standard.includes(w.symbol(name).name) || this.derives(name, w.cl('CONDITION')) ? 'STANDARD-CLASS'
        : 'BUILT-IN-CLASS';
      this.ensureClass(name, w.cl(meta));
    }
  }

  ensureClass(name: Word, metaclass: Word): Word {
    const known = this.classes.get(name);
    if (known !== undefined) return known;
    const identity = this.world.heap.allocate('record', [metaclass, name, this.classMarker, name, this.world.nil]);
    this.classes.set(name, identity);
    this.changed();
    return identity;
  }

  findClass(name: Word) { return this.classes.get(name); }

  requireClass(name: Word): Word {
    const found = this.findClass(name);
    if (found === undefined) fault('unknown class ' + this.world.symbol(name).name, 'ERROR');
    return found;
  }

  isClass(value: Word) {
    const h = this.world.heap;
    return h.kind(value) === 'record' && h.length(value) === 5 && h.get(value, 2) === this.marker;
  }

  className(value: Word): Word | undefined {
    if (this.isClass(value)) return this.world.heap.get(value, 1);
  }

  setClassName(cls: Word, name: Word) {
    const w = this.world;
    if (!this.isClass(cls)) typeFault(w, cls, 'CLASS', 'expected a class');
    w.symbol(name);
    w.heap.set(cls, 1, name);
    return name;
  }

  bindClass(name: Word, cls: Word) {
    const w = this.world;
    w.symbol(name);
    if (cls === w.nil) this.classes.delete(name);
    else {
      if (!this.isClass(cls)) typeFault(w, cls, 'CLASS', 'expected a class');
      this.classes.set(name, cls);
    }
    this.changed();
    return cls;
  }

  /** A descriptor field, rather than a binding lookup, distinguishes
   * ordinary user classes, including those that no longer have a name. */
  isStandard(cls: Word): boolean {
    return this.isClass(cls) && this.world.heap.get(cls, 3) === this.world.nil;
  }

  /** Forward references are owned by their subclass edges. The weak map
   * lets a future definition fill in the same identity. */
  private forward(name: Word) {
    const w = this.world, h = w.heap;
    const existing = this.pending.get(name);
    if (existing !== undefined && h.alive(existing)) return existing;
    const cls = h.allocate('record', [w.cl('STANDARD-CLASS'), name, this.classMarker, w.nil, w.nil]);
    this.pending.set(name, cls);
    return cls;
  }

  defineStandard(name: Word, supers: Word[]): Word {
    const w = this.world, h = w.heap;
    this.typeName(name);
    const names = supers.length ? supers : [w.cl('STANDARD-OBJECT')];
    if (new Set(names).size !== names.length) fault('duplicate direct superclass');
    return h.scope(keep => {
      keep(name);
      for (const parent of names) { w.symbol(parent); keep(parent); }
      for (const [key, cls] of this.pending) if (!h.alive(cls)) this.pending.delete(key);
      // DEFCLASS revises a properly named class. A program may have
      // changed CLASS-NAME while leaving the FIND-CLASS association intact.
      const old = this.classes.get(name);
      const cls = keep(old !== undefined && this.className(old) === name ? old : this.forward(name));
      if (!this.isStandard(cls)) fault('expected a standard class', 'ERROR');
      const parents = names.map(parent => keep(this.classes.get(parent) ?? this.forward(parent)));
      for (const parent of parents)
        if (h.get(parent, 0) === w.cl('BUILT-IN-CLASS')) fault('cannot subclass a built-in class', 'ERROR');
      // A layout-only revision still runs the instance update protocol.
      // Its class identity and the precedence facts used by dispatch persist.
      const previous = h.get(cls, 4);
      if (cls === old && previous !== w.nil && h.length(previous) === parents.length &&
          parents.every((parent, i) => h.get(previous, i) === parent)) return cls;
      const bases = keep(h.allocate('vector', parents));
      // Use the proposed edges just for this traversal. A forward reference
      // can postpone finalization, but a known cycle can already be rejected.
      linearize(cls, node => node === cls ? parents : this.direct(node, true));
      h.set(cls, 4, bases);
      this.pending.delete(name);
      if (cls === old) this.changed(cls);
      else this.bindClass(name, cls);
      return cls;
    });
  }

  private direct(cls: Word, allowForward = false): Word[] {
    const w = this.world, h = w.heap;
    const key = h.get(cls, 3);
    if (key === w.nil) {
      const bases = h.get(cls, 4);
      if (bases === w.nil) {
        if (allowForward) return [];
        fault('unresolved superclass ' + w.symbol(h.get(cls, 1)).name, 'ERROR');
      }
      return Array.from({ length: h.length(bases) }, (_, i) => h.get(bases, i));
    }
    if (key === w.t) return [];
    const result: Word[] = [];
    const add = (name: Word) => {
      const target = this.classes.get(name);
      if (target !== undefined) result.push(target);
      else for (const parent of this.parents.get(name) ?? []) add(parent);
    };
    for (const parent of this.parents.get(key) ?? []) add(parent);
    return result.length ? result : [this.requireClass(w.t)];
  }

  /** Inspect the reachable identity edges without finalizing a layout.
   * An indirect forward declaration is as relevant as a missing parent. */
  classResolved(cls: Word): boolean {
    const w = this.world;
    const seen = new Set([cls]);
    for (const item of seen) {
      if (!this.isStandard(item)) continue;
      if (w.heap.get(item, 4) === w.nil) return false;
      for (const parent of this.direct(item)) seen.add(parent);
    }
    return true;
  }

  classPrecedence(cls: Word): readonly Word[] {
    if (!this.isClass(cls)) typeFault(this.world, cls, 'CLASS', 'expected a class');
    const known = this.orders.get(cls);
    if (known) return known;
    const order = linearize(cls, node => this.direct(node));
    this.orders.set(cls, order);
    return order;
  }

  protected instanceClass(value: Word) {
    const h = this.world.heap;
    if (h.kind(value) === 'record' && h.length(value) >= 2 && h.get(value, 0) === this.tag)
      return h.get(value, 1);
  }

  classOf(value: Word): Word {
    const w = this.world, h = w.heap;
    if (h.kind(value) === 'record') {
      const cls = this.instanceClass(value);
      if (cls !== undefined) return cls;
      const layout = w.structures.of(value);
      if (layout) return layout.identity;
    }
    const nominal = this.of(value);
    for (const name of this.precedence(nominal)) {
      const cls = this.findClass(name);
      if (cls !== undefined) return cls;
    }
    return this.requireClass(w.t);
  }

  private *names() {
    if (this.marker !== undefined) yield this.marker;
    if (this.tag !== undefined) yield this.tag;
    yield* this.classes.keys();
    yield* this.classes.values();
    for (const [name, bases] of this.parents) {
      yield name;
      yield* bases;
    }
  }

  hasTypeName(name: Word): boolean {
    const w = this.world;
    return name === w.t || name === w.nil || this.parents.has(name) || this.classes.has(name) ||
      !!w.structures.get(name) || w.symbol(name).typeExpander.bound;
  }

  /** A type name and a declaration identifier cannot name the same
   * symbol. Check both orders of definition in the live world. */
  declare(name: Word) {
    const symbol = this.world.symbol(name);
    if (this.hasTypeName(name))
      fault('a type name cannot be a declaration identifier');
    symbol.declaration = true;
  }

  typeName(name: Word) {
    const symbol = this.world.symbol(name);
    if (symbol.declaration) fault('a declaration identifier cannot name a type');
    return symbol;
  }

  define(name: Word, parents: Word[]): void {
    this.typeName(name);
    for (const parent of parents) {
      this.world.symbol(parent);
      if (this.derives(parent, name)) fault('cyclic type inheritance');
    }
    const order = linearize(name, key => key === name ? parents : this.parents.get(key) ?? []);
    this.parents.set(name, parents.slice());
    this.changed();
    this.orders.set(name, order);
  }

  /** Lookup by ordered direct supertypes uses symbol identity, including
   * for private names that survive an image without a package binding. */
  findDerived(parents: readonly Word[], accept: (name: Word) => boolean) {
    for (const [name, bases] of this.parents)
      if (bases.length === parents.length && bases.every((base, i) => base === parents[i]) && accept(name))
        return name;
  }

  /** With proposed parents, compute the order before publishing a definition. */
  precedence(name: Word, parents?: Word[]): readonly Word[] {
    if (parents) return linearize(name, key => key === name ? parents : this.parents.get(key) ?? []);
    const known = this.orders.get(name);
    if (known) return known;
    const order = linearize(name, key => this.parents.get(key) ?? []);
    this.orders.set(name, order);
    return order;
  }

  derives(name: Word, parent: Word): boolean {
    if (parent === this.world.t || name === parent) return true;
    const child = this.classes.get(name) ?? name, base = this.classes.get(parent) ?? parent;
    if (child === base) return true;
    if (this.isClass(name) || this.isStandard(child)) return this.classPrecedence(child).includes(base);
    if (this.isStandard(base)) return false;
    const pending = [name], seen = new Set<Word>();
    while (pending.length) {
      const type = pending.pop()!;
      if (type === parent) return true;
      if (seen.has(type)) continue;
      seen.add(type);
      const bases = this.parents.get(type);
      if (bases) pending.push(...bases);
    }
    return false;
  }
}

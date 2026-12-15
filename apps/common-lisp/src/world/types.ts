import { arrayInfo, isStringElement, stringElements, type Element } from './arrays.ts';
import { integer } from './bounds.ts';
import { fault } from './faults.ts';
import type { Machine } from './machine.ts';
import type { Word } from './heap.ts';
import { complexParts, containsReal, intersect, ranges, type Band } from './type-ranges.ts';
import { is, named, subset, type Answer, type Type } from './type-proof.ts';
import { eql } from './equality.ts';
import { list, unpack } from './list.ts';
import type { World } from './world.ts';

export type ArrayType = {
  simple: boolean;
  /** Undefined is unconstrained. The first alternative is used on allocation. */
  elements?: readonly Element[];
  rank?: bigint;
  dimensions?: (bigint | undefined)[];
};

/** Relations shared by handler dispatch, TYPEP and condition slot declarations.
 * Class keys are symbol identities, including uninterned and shadowed names. */
export class Types {
  private readonly world: World;
  private readonly parents = new Map<Word, Word[]>();
  private readonly classes = new Map<Word, Word>();
  private readonly orders = new Map<Word, readonly Word[]>();

  private machine?: Machine;

  /** Synchronous calls nest on a world, including calls from a DEFTYPE
   * expander. Leave no reference to a closed or nonlocally exited machine. */
  enter(machine: Machine): () => void {
    const outer = this.machine;
    this.machine = machine;
    return () => { this.machine = outer; };
  }

  private call(fn: Word, ...args: Word[]) {
    if (!this.machine) fault('Lisp type callbacks require an active machine');
    return this.machine.call(fn, args)[0] ?? this.world.nil;
  }

  expanded<R>(spec: Word, use: (expanded: Word) => R, env = this.world.nil): R {
    const w = this.world, h = w.heap;
    return h.scope(keep => {
      keep(spec);
      keep(env);
      const seen = new Set<Word>();
      for (;;) {
        const name = this.className(spec);
        if (name !== undefined) return use(name);
        const atomic = h.kind(spec) !== 'pair';
        const symbol = w.symbol(atomic ? spec : h.get(spec, 0));
        if (!symbol.typeExpander.bound) return use(spec);
        if (seen.has(spec)) fault('cyclic type expansion');
        seen.add(spec);
        const form = atomic ? keep(list(h, [spec])) : spec;
        spec = keep(this.call(symbol.typeExpander.get(), form, env));
      }
    });
  }

  constructor(world: World) {
    this.world = world;
    world.heap.roots(() => this.names());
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
    group('STANDARD-OBJECT', 'CLASS');
    group('CLASS', 'STRUCTURE-CLASS', 'STANDARD-CLASS', 'BUILT-IN-CLASS');
    group('NUMBER', 'REAL', 'COMPLEX');
    group('REAL', 'FLOAT', 'RATIONAL');
    group('RATIONAL', 'INTEGER', 'RATIO');
    group('INTEGER', 'FIXNUM', 'BIGNUM');
    group('FLOAT', 'SINGLE-FLOAT', 'DOUBLE-FLOAT');
    group('SYMBOL', 'KEYWORD', 'BOOLEAN');
    group('BOOLEAN', 'NULL');
    group('LIST', 'NULL', 'CONS');
    group('SEQUENCE', 'LIST', 'VECTOR');
    group('ARRAY', 'VECTOR', 'SIMPLE-ARRAY');
    group('VECTOR', 'SIMPLE-VECTOR', 'STRING', 'BIT-VECTOR');
    group('SIMPLE-ARRAY', 'SIMPLE-VECTOR', 'SIMPLE-STRING', 'SIMPLE-BIT-VECTOR');
    group('STRING', 'SIMPLE-STRING');
    group('BIT-VECTOR', 'SIMPLE-BIT-VECTOR');
    group('CHARACTER', 'STANDARD-CHAR');
    group('FUNCTION', 'COMPILED-FUNCTION');
    group('STREAM', 'STRING-STREAM', 'FILE-STREAM', 'BROADCAST-STREAM', 'CONCATENATED-STREAM',
      'ECHO-STREAM', 'TWO-WAY-STREAM', 'SYNONYM-STREAM');
    group('PATHNAME', 'LOGICAL-PATHNAME');
    group('CONDITION', 'SIMPLE-CONDITION', 'SERIOUS-CONDITION', 'WARNING');
    group('SERIOUS-CONDITION', 'ERROR', 'STORAGE-CONDITION');
    group('WARNING', 'STYLE-WARNING', 'SIMPLE-WARNING');
    group('ERROR', 'ARITHMETIC-ERROR', 'CELL-ERROR', 'CONTROL-ERROR', 'FILE-ERROR',
      'PACKAGE-ERROR', 'PARSE-ERROR', 'PRINT-NOT-READABLE', 'PROGRAM-ERROR',
      'SIMPLE-ERROR', 'STREAM-ERROR', 'TYPE-ERROR');
    group('SIMPLE-CONDITION', 'SIMPLE-ERROR', 'SIMPLE-WARNING', 'SIMPLE-TYPE-ERROR');
    group('TYPE-ERROR', 'SIMPLE-TYPE-ERROR');
    group('CELL-ERROR', 'UNBOUND-SLOT', 'UNBOUND-VARIABLE', 'UNDEFINED-FUNCTION');
    group('STREAM-ERROR', 'END-OF-FILE', 'READER-ERROR');
    group('PARSE-ERROR', 'READER-ERROR');
    group('ARITHMETIC-ERROR', 'DIVISION-BY-ZERO', 'FLOATING-POINT-INEXACT',
      'FLOATING-POINT-INVALID-OPERATION', 'FLOATING-POINT-OVERFLOW', 'FLOATING-POINT-UNDERFLOW');
  }

  /** Only class-defining operators publish identities. A type predicate,
   * derived name or interval by itself never creates a class. */
  ensureClass(name: Word, metaclass: Word): Word {
    const known = this.classes.get(name);
    if (known !== undefined) return known;
    const identity = this.world.heap.allocate('record', [metaclass, name]);
    this.classes.set(name, identity);
    return identity;
  }

  findClass(name: Word) { return this.classes.get(name); }

  className(value: Word): Word | undefined {
    const h = this.world.heap;
    if (h.kind(value) !== 'record' || h.length(value) < 2) return;
    const name = h.get(value, 1);
    if (this.classes.get(name) === value) return name;
  }

  private *names() {
    yield* this.classes.values();
    for (const [name, bases] of this.parents) {
      yield name;
      yield* bases;
    }
  }

  /** A type name and a declaration identifier cannot name the same
   * symbol. Check both orders of definition in the live world. */
  declare(name: Word) {
    const w = this.world, symbol = w.symbol(name);
    if (name === w.t || name === w.nil || this.parents.has(name) || this.classes.has(name) ||
        w.structures.get(name) || symbol.typeExpander.bound)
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
    const order = this.linearize(name, parents);
    this.parents.set(name, parents.slice());
    this.orders.clear();
    this.orders.set(name, order);
  }

  /** CLHS 4.3.5.1. Respect the local order of every direct superclass list.
   * Break ties with the most recently emitted direct subclass. */
  private linearize(name: Word, parents: Word[]) {
    const bases = (type: Word) => type === name ? parents : this.parents.get(type) ?? [];
    const remaining = new Set([name]), before = new Map<Word, Set<Word>>();
    const pending = [name];
    for (const type of pending) {
      let previous = type;
      for (const base of bases(type)) {
        if (!remaining.has(base)) { remaining.add(base); pending.push(base); }
        const predecessors = before.get(base) ?? new Set<Word>();
        predecessors.add(previous);
        before.set(base, predecessors);
        previous = base;
      }
    }
    const result: Word[] = [];
    while (remaining.size) {
      let choice: Word | undefined = result.length ? undefined : name;
      for (let i = result.length - 1; i >= 0 && choice === undefined; i--)
        choice = bases(result[i]).find(b => remaining.has(b) && !before.get(b)?.size);
      if (choice === undefined) fault('inconsistent class precedence');
      result.push(choice);
      remaining.delete(choice);
      for (const predecessors of before.values()) predecessors.delete(choice);
    }
    return result;
  }

  /** With proposed parents, compute the order before publishing a definition. */
  precedence(name: Word, parents?: Word[]): readonly Word[] {
    if (parents) return this.linearize(name, parents);
    const known = this.orders.get(name);
    if (known) return known;
    const order = this.linearize(name, this.parents.get(name) ?? []);
    this.orders.set(name, order);
    return order;
  }

  derives(name: Word, parent: Word): boolean {
    if (parent === this.world.t) return true;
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

  of(value: Word): Word {
    const w = this.world, h = w.heap;
    switch (h.kind(value)) {
      case 'symbol':
        if (value === w.nil) return w.cl('NULL');
        if (value === w.t) return w.cl('BOOLEAN');
        return w.cl(w.symbol(value).home === w.package('KEYWORD') ? 'KEYWORD' : 'SYMBOL');
      case 'fixnum': return w.cl('FIXNUM');
      case 'integer': return w.cl('BIGNUM');
      case 'ratio': return w.cl('RATIO');
      case 'complex': return w.cl('COMPLEX');
      case 'float': return w.cl(h.floatFormat(value) === 'single' ? 'SINGLE-FLOAT' : 'DOUBLE-FLOAT');
      case 'pair': return w.cl('CONS');
      case 'array': {
        const a = arrayInfo(h, value)!;
        if (a.dimensions.length !== 1) return w.cl(a.simple ? 'SIMPLE-ARRAY' : 'ARRAY');
        if (isStringElement(a.element)) return w.cl(a.simple ? 'SIMPLE-STRING' : 'STRING');
        if (a.element === 'BIT') return w.cl(a.simple ? 'SIMPLE-BIT-VECTOR' : 'BIT-VECTOR');
        return w.cl(a.simple && a.element === 'T' ? 'SIMPLE-VECTOR' : 'VECTOR');
      }
      case 'vector': return w.cl('SIMPLE-VECTOR');
      case 'bit-vector': return w.cl('SIMPLE-BIT-VECTOR');
      case 'string': return w.cl('SIMPLE-STRING');
      case 'character': return w.cl(/^[\n -~]$/.test(h.characterValue(value)) ? 'STANDARD-CHAR' : 'CHARACTER');
      case 'closure': return w.cl('COMPILED-FUNCTION');
      case 'record':
        if (h.length(value) && h.kind(h.get(value, 0)) === 'symbol') return h.get(value, 0);
        return w.t;
      case 'weak': case 'cell': return w.t;
    }
  }

  /** Lisp TYPE-OF preserves physical array dimensions including capacity.
   * Internal record dispatch only needs the nominal classifier above. */
  typeOf(value: Word): Word {
    const w = this.world, h = w.heap;
    const a = arrayInfo(h, value);
    if (!a) return this.of(value);
    const dimensions = list(h, a.dimensions.map(d => h.integer(BigInt(d))));
    return list(h, [w.cl(a.simple ? 'SIMPLE-ARRAY' : 'ARRAY'), w.cl(a.element), dimensions]);
  }

  /** Complex rationals preserve exact part types. Float aliases denote the
   * same physical format in both TYPEP and UPGRADED-COMPLEX-PART-TYPE. */
  complexPart(spec: Word, env = this.world.nil): Word {
    const w = this.world;
    return this.expanded(spec, x => {
      if (x === w.cl('SHORT-FLOAT')) return w.cl('SINGLE-FLOAT');
      if (x === w.cl('LONG-FLOAT')) return w.cl('DOUBLE-FLOAT');
      return x;
    }, env);
  }

  private parse(spec: Word, env: Word, keep: (word: Word) => Word): Type {
    const w = this.world, h = w.heap;
    return this.expanded(spec, expanded => {
      keep(expanded);
      const compound = h.kind(expanded) === 'pair';
      const [head, ...args] = compound ? unpack(w, expanded) : [expanded];
      const symbol = w.symbol(head), any = w.cl('*');
      if (symbol.home !== w.package('CL')) return named(head);
      const op = symbol.name;
      const read = (x: Word) => this.parse(x, env, keep);
      const part = (x: Word = any, fallback = w.t) => read(x === any ? fallback : x);
      const real = (bands: Band[]): Type => bands.length ? { kind: 'real', bands } : named(w.nil);
      switch (op) {
        case 'AND': case 'OR': {
          const terms = args.map(read);
          if (!terms.length) return named(op === 'AND' ? w.t : w.nil);
          if (terms.length === 1) return terms[0];
          if (op === 'AND' && terms.every(x => x.kind === 'real'))
            return real(terms.map(x => x.bands).reduce(intersect));
          return { kind: op === 'AND' ? 'and' : 'or', terms };
        }
        case 'NOT': {
          const type = read(args[0]);
          if (is(type, w.t)) return named(w.nil);
          if (is(type, w.nil)) return named(w.t);
          return type.kind === 'not' ? type.type : { kind: 'not', type };
        }
        case 'SATISFIES': return { kind: 'satisfies', fn: args[0] };
        case 'EQL': case 'MEMBER': return args.length ? { kind: 'member', values: args } : named(w.nil);
        case 'FUNCTION': return compound ? { kind: 'signature' } : named(head);
        case 'COMPILED-FUNCTION': return named(w.cl('FUNCTION'));
        case 'VALUES': return { kind: 'signature' };
        case 'EXTENDED-CHAR': return named(w.nil);
        case 'BASE-CHAR': return named(w.cl('CHARACTER'));
        case 'CONS': {
          const car = part(args[0]), cdr = part(args[1]);
          if (is(car, w.nil) || is(cdr, w.nil)) return named(w.nil);
          return { kind: 'cons', car, cdr };
        }
        case 'COMPLEX': {
          let component = part(args[0], w.cl('REAL'));
          if (component.kind === 'real') component = real(complexParts(component.bands));
          if (is(component, w.nil)) return named(w.nil);
          return { kind: 'complex', part: component };
        }
      }
      const intervals = ranges(w, head, op, args);
      if (intervals) return real(intervals);
      const shape = this.arraySpec(op, args, env);
      return shape ? { kind: 'array', shape } : named(head);
    }, env);
  }

  private contains(value: Word, type: Type): boolean {
    const w = this.world, h = w.heap;
    switch (type.kind) {
      case 'name':
        if (type.name === w.nil) return false;
        if (type.name === w.cl('ATOM')) return h.kind(value) !== 'pair';
        return this.derives(this.of(value), type.name);
      case 'signature': fault('FUNCTION signatures and VALUES are invalid in TYPEP', 'ERROR');
      case 'satisfies': return this.call(type.fn, value) !== w.nil;
      case 'member': return type.values.some(x => eql(h, value, x));
      case 'and': return type.terms.every(x => this.contains(value, x));
      case 'or': return type.terms.some(x => this.contains(value, x));
      case 'not': return !this.contains(value, type.type);
      case 'real': return containsReal(h, type.bands, value);
      case 'complex': return h.kind(value) === 'complex' && this.contains(h.get(value, 0), type.part)
        && this.contains(h.get(value, 1), type.part);
      case 'cons': return h.kind(value) === 'pair' && this.contains(h.get(value, 0), type.car)
        && this.contains(h.get(value, 1), type.cdr);
      case 'array': {
        const a = arrayInfo(h, value), spec = type.shape;
        if (!a || (spec.simple && !a.simple) ||
          (spec.elements !== undefined && !spec.elements.includes(a.element)) ||
          (spec.rank !== undefined && spec.rank !== BigInt(a.dimensions.length))) return false;
        return spec.dimensions?.every((d, i) => d === undefined || d === BigInt(a.dimensions[i])) ?? true;
      }
    }
  }

  matches(value: Word, spec: Word, env = this.world.nil): boolean {
    return this.world.heap.scope(keep => {
      keep(value);
      return this.contains(value, this.parse(spec, env, keep));
    });
  }

  subtype(a: Word, b: Word, env = this.world.nil): Answer {
    return this.world.heap.scope(keep => {
      keep(b);
      keep(env);
      const left = this.parse(a, env, keep), right = this.parse(b, env, keep);
      return subset(this.world, left, right, (x, type) => this.contains(x, type));
    });
  }

  /** Describe the finite integer domain without constructing a two-to-N
   * endpoint. The stream provider rounds the required bits up to octets. */
  streamElement(spec: Word) {
    const w = this.world, h = w.heap;
    return h.scope(keep => {
      const type = this.parse(spec, w.nil, keep);
      if (subset(w, type, named(w.cl('CHARACTER')), (x, t) => this.contains(x, t)) === 'yes')
        return 'character' as const;
      let bits = 0n, signed = false;
      const value = (n: bigint) => {
        if (n < 0n) { signed = true; n = ~n; }
        const width = n ? BigInt(n.toString(2).length) : 0n;
        if (width > bits) bits = width;
      };
      const include = (t: Type): boolean => {
        if (t.kind === 'or') return t.terms.every(include);
        if (t.kind === 'member') return t.values.every(x => {
          if (!integer(h.kind(x))) return false;
          value(h.integerValue(x));
          return true;
        });
        if (t.kind !== 'real') return false;
        for (const b of t.bands) {
          if (b.kind !== 'integer' || !b.lo || !b.hi) return false;
          for (const p of [b.lo.point, b.hi.point]) {
            if ('bits' in p) {
              if (p.negative) signed = true;
              if (p.bits > bits) bits = p.bits;
            } else value(p[0]);
          }
        }
        return true;
      };
      return include(type) ? { signed, bits: signed ? bits + 1n : bits } : undefined;
    });
  }

  /** Choose the most specific storage whose inclusion can be proved.
   * The empty type fits every storage class and has a dedicated descriptor. */
  arrayElement(spec: Word, env = this.world.nil): Element {
    const w = this.world;
    return w.heap.scope(keep => {
      const actual = this.parse(spec, env, keep);
      for (const kind of ['NIL', 'BIT', 'CHARACTER'] as const) {
        const storage = this.parse(w.cl(kind), env, keep);
        if (subset(w, actual, storage, (x, t) => this.contains(x, t)) === 'yes') return kind;
      }
      return 'T';
    });
  }

  arrayType(spec: Word): ArrayType | undefined {
    return this.world.heap.scope(keep => {
      const type = this.parse(spec, this.world.nil, keep);
      if (type.kind === 'array') return type.shape;
    });
  }

  private arraySpec(op: string, args: Word[], env: Word): ArrayType | undefined {
    const w = this.world, h = w.heap, any = w.cl('*');
    const size = (x: Word = any) => x === any ? undefined : h.integerValue(x);
    const elements = () => args[0] === undefined || args[0] === any ? undefined : [this.arrayElement(args[0], env)];
    const vector = (elements?: readonly Element[], length?: Word): ArrayType =>
      ({ simple: op.startsWith('SIMPLE-'), rank: 1n, elements, dimensions: [size(length)] });
    switch (op) {
      case 'STRING': case 'SIMPLE-STRING': return vector(stringElements, args[0]);
      case 'BASE-STRING': case 'SIMPLE-BASE-STRING': return vector(['CHARACTER'], args[0]);
      case 'BIT-VECTOR': case 'SIMPLE-BIT-VECTOR': return vector(['BIT'], args[0]);
      case 'SIMPLE-VECTOR': return vector(['T'], args[0]);
      case 'VECTOR': return vector(elements(), args[1]);
      case 'ARRAY': case 'SIMPLE-ARRAY': {
        const array = { elements: elements(), simple: op === 'SIMPLE-ARRAY' };
        const shape = args[1] ?? any;
        if (shape === any) return array;
        if (integer(h.kind(shape))) return { ...array, rank: h.integerValue(shape) };
        const dimensions = unpack(w, shape).map(x => size(x));
        return { ...array, rank: BigInt(dimensions.length), dimensions };
      }
    }
  }
}

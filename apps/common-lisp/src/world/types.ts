import { arrayInfo, type Element } from './arrays.ts';
import { integer } from './bounds.ts';
import { fault } from './faults.ts';
import type { Machine } from './machine.ts';
import type { Word } from './heap.ts';
import { compareReal } from './arithmetic.ts';
import { eql } from './equality.ts';
import { list, unpack } from './list.ts';
import type { World } from './world.ts';

export type ArrayType = {
  simple: boolean;
  element?: Element;
  rank?: bigint;
  dimensions?: (bigint | undefined)[];
};

/** Relations shared by handler dispatch, TYPEP and condition slot declarations.
 * Class keys are symbol identities, including uninterned and shadowed names. */
export class Types {
  private readonly world: World;
  private readonly parents = new Map<Word, Word[]>();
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
      for (const child of children) {
        const name = world.cl(child);
        this.parents.set(name, [...this.parents.get(name) ?? [], base]);
      }
    };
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
    group('STREAM', 'STRING-STREAM', 'FILE-STREAM');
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

  private *names() {
    for (const [name, bases] of this.parents) {
      yield name;
      yield* bases;
    }
  }

  define(name: Word, parents: Word[]): void {
    this.world.symbol(name);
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
        if (a.element === 'CHARACTER') return w.cl(a.simple ? 'SIMPLE-STRING' : 'STRING');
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

  /** Rational complex parts retain their exact words and ranges. A floating
   * alias names the same format as the corresponding heap tag. */
  complexPart(spec: Word, env = this.world.nil): Word {
    const w = this.world;
    return this.expanded(spec, x => {
      if (x === w.cl('SHORT-FLOAT')) return w.cl('SINGLE-FLOAT');
      if (x === w.cl('LONG-FLOAT')) return w.cl('DOUBLE-FLOAT');
      return x;
    }, env);
  }

  /** Upgrading defines storage classes. BIT and CHARACTER have no common
   * members. The empty element type is a subtype of both. */
  arrayElement(spec: Word, env = this.world.nil): Element {
    return this.expanded(spec, x => this.storage(x, env), env);
  }

  private storage(spec: Word, env: Word): Element {
    const w = this.world, h = w.heap;
    const [head, ...args] = h.kind(spec) === 'pair' ? unpack(w, spec) : [spec];
    const symbol = w.symbol(head);
    if (symbol.home !== w.package('CL')) return 'T';
    switch (symbol.name) {
      case 'NIL': case 'EXTENDED-CHAR': return 'NIL';
      case 'CHARACTER': case 'BASE-CHAR': case 'STANDARD-CHAR': return 'CHARACTER';
      case 'BIT': return 'BIT';
      case 'UNSIGNED-BYTE': return args[0] === h.integer(1n) ? 'BIT' : 'T';
      case 'MOD': return h.integerValue(args[0]) <= 2n ? 'BIT' : 'T';
      case 'INTEGER': {
        const bound = (x: Word | undefined, adjustment: bigint) =>
          x === undefined || x === w.cl('*') ? undefined :
          h.kind(x) === 'pair' ? h.integerValue(h.get(x, 0)) + adjustment : h.integerValue(x);
        const lo = bound(args[0], 1n), hi = bound(args[1], -1n);
        if (lo === undefined || hi === undefined) return 'T';
        return lo > hi ? 'NIL' : lo >= 0n && hi <= 1n ? 'BIT' : 'T';
      }
      case 'EQL': case 'MEMBER':
        if (!args.length) return 'NIL';
        if (args.every(x => h.kind(x) === 'character')) return 'CHARACTER';
        return args.every(x => x === 0n || x === 2n) ? 'BIT' : 'T';
      case 'OR': case 'AND': {
        const union = symbol.name === 'OR';
        const identity = union ? 'NIL' : 'T';
        let result: Element = identity;
        for (const arg of args) {
          const element = this.arrayElement(arg, env);
          if (result === identity) result = element;
          else if (element !== identity && element !== result) return union ? 'T' : 'NIL';
        }
        return result;
      }
      case 'NOT': return args[0] === w.t ? 'NIL' : 'T';
      default: return 'T';
    }
  }

  /** Constructors and membership share one interpretation of wildcard
   * positions. Keep dimensions exact until allocation has checked limits. */
  arrayType(spec: Word): ArrayType | undefined {
    const w = this.world;
    const [head, ...args] = w.heap.kind(spec) === 'pair' ? unpack(w, spec) : [spec];
    const symbol = w.symbol(head);
    if (symbol.home === w.package('CL')) return this.arraySpec(symbol.name, args);
  }

  private arraySpec(op: string, args: Word[]): ArrayType | undefined {
    const w = this.world, h = w.heap, any = w.cl('*');
    const size = (x: Word = any) => x === any ? undefined : h.integerValue(x);
    const element = () => args[0] === undefined || args[0] === any ? undefined : this.arrayElement(args[0]);
    const vector = (element?: Element, length?: Word): ArrayType =>
      ({ simple: op.startsWith('SIMPLE-'), rank: 1n, element, dimensions: [size(length)] });
    switch (op) {
      case 'STRING': case 'SIMPLE-STRING': case 'BASE-STRING': case 'SIMPLE-BASE-STRING':
        return vector('CHARACTER', args[0]);
      case 'BIT-VECTOR': case 'SIMPLE-BIT-VECTOR': return vector('BIT', args[0]);
      case 'SIMPLE-VECTOR': return vector('T', args[0]);
      case 'VECTOR': return vector(element(), args[1]);
      case 'ARRAY': case 'SIMPLE-ARRAY': {
        const array = { element: element(), simple: op === 'SIMPLE-ARRAY' };
        const shape = args[1] ?? any;
        if (shape === any) return array;
        if (integer(h.kind(shape))) return { ...array, rank: h.integerValue(shape) };
        const dimensions = unpack(w, shape).map(x => size(x));
        return { ...array, rank: BigInt(dimensions.length), dimensions };
      }
    }
  }

  matches(value: Word, spec: Word, env = this.world.nil): boolean {
    return this.expanded(spec, x => this.test(value, x, env), env);
  }

  private test(value: Word, spec: Word, env: Word): boolean {
    const w = this.world, h = w.heap;
    const parts = h.kind(spec) === 'pair' ? unpack(w, spec) : [spec];
    const [head, ...args] = parts;
    const symbol = w.symbol(head);
    const op = symbol.home === w.package('CL') ? symbol.name : undefined;
    const actual = this.of(value);
    const any = w.cl('*');
    const fits = (x: Word, t: Word = any) => t === any || this.matches(x, t, env);
    switch (op) {
      case 'SATISFIES': return this.call(args[0], value) !== w.nil;
      case 'AND': return args.every(t => this.matches(value, t, env));
      case 'OR': return args.some(t => this.matches(value, t, env));
      case 'NOT': return !this.matches(value, args[0], env);
      case 'EQL': case 'MEMBER': return args.some(x => eql(h, value, x));
      case 'ATOM': return h.kind(value) !== 'pair';
      case 'BIT': return value === 0n || value === 2n;
      case 'BASE-CHAR': return h.kind(value) === 'character';
      case 'EXTENDED-CHAR': return false;
      case 'CONS': return h.kind(value) === 'pair' && fits(h.get(value, 0), args[0]) && fits(h.get(value, 1), args[1]);
      case 'COMPLEX': {
        const part = this.complexPart(args[0] ?? any);
        return h.kind(value) === 'complex' && fits(h.get(value, 0), part) && fits(h.get(value, 1), part);
      }
      case 'MOD': case 'SIGNED-BYTE': case 'UNSIGNED-BYTE': {
        if (!this.derives(actual, w.cl('INTEGER'))) return false;
        const x = h.integerValue(value);
        if (op === 'MOD') return x >= 0n && x < h.integerValue(args[0]);
        if (op === 'UNSIGNED-BYTE' && x < 0n) return false;
        if (args[0] === undefined || args[0] === any) return true;
        const bits = h.integerValue(args[0]) - (op === 'SIGNED-BYTE' ? 1n : 0n);
        return ((x < 0n ? ~x : x) >> bits) === 0n;
      }
      case 'SHORT-FLOAT': case 'LONG-FLOAT': case 'INTEGER': case 'RATIONAL':
      case 'REAL': case 'SINGLE-FLOAT': case 'DOUBLE-FLOAT': case 'FLOAT': {
        const type = op === 'SHORT-FLOAT' ? w.cl('SINGLE-FLOAT') : op === 'LONG-FLOAT' ? w.cl('DOUBLE-FLOAT') : head;
        if (!this.derives(actual, type)) return false;
        return args.every((bound, i) => {
          if (bound === any) return true;
          const open = h.kind(bound) === 'pair';
          const d = compareReal(h, value, open ? h.get(bound, 0) : bound);
          return (i === 0 ? d : -d) >= (open ? 1n : 0n);
        });
      }
      default: {
        const spec = op && this.arraySpec(op, args);
        if (!spec) return this.derives(actual, head);
        const a = arrayInfo(h, value);
        if (!a || (spec.simple && !a.simple) ||
          (spec.element !== undefined && spec.element !== a.element) ||
          (spec.rank !== undefined && spec.rank !== BigInt(a.dimensions.length))) return false;
        return spec.dimensions?.every((d, i) => d === undefined || d === BigInt(a.dimensions[i])) ?? true;
      }
    }
  }
}

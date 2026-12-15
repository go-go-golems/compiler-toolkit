import { fault } from './faults.ts';
import type { Word } from './heap.ts';
import { compareReal } from './arithmetic.ts';
import { eql } from './primitives.ts';
import { unpack } from './list.ts';
import type { World } from './world.ts';

/** Relations shared by handler dispatch, TYPEP and condition slot declarations.
 * Class keys are symbol identities, including uninterned and shadowed names. */
export class Types {
  private readonly world: World;
  private readonly parents = new Map<Word, Word[]>();
  private readonly orders = new Map<Word, readonly Word[]>();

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
  complexPart(spec: Word): Word {
    const w = this.world;
    if (spec === w.cl('SHORT-FLOAT')) return w.cl('SINGLE-FLOAT');
    if (spec === w.cl('LONG-FLOAT')) return w.cl('DOUBLE-FLOAT');
    return spec;
  }

  matches(value: Word, spec: Word): boolean {
    const w = this.world, h = w.heap;
    const parts = h.kind(spec) === 'pair' ? unpack(w, spec) : [spec];
    const [head, ...args] = parts;
    const symbol = w.symbol(head);
    const op = symbol.home === w.package('CL') ? symbol.name : undefined;
    const actual = this.of(value);
    const any = w.cl('*');
    const fits = (x: Word, t: Word = any) => t === any || this.matches(x, t);
    const size = (n: Word = any) => n === any || h.integerValue(n) === BigInt(h.length(value));
    switch (op) {
      case 'AND': return args.every(t => this.matches(value, t));
      case 'OR': return args.some(t => this.matches(value, t));
      case 'NOT': return !this.matches(value, args[0]);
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
      case 'BASE-STRING': case 'SIMPLE-BASE-STRING': return h.kind(value) === 'string' && size(args[0]);
      case 'STRING': case 'SIMPLE-STRING': case 'BIT-VECTOR': case 'SIMPLE-BIT-VECTOR': case 'SIMPLE-VECTOR':
        return this.derives(actual, head) && size(args[0]);
      case 'VECTOR': case 'ARRAY': case 'SIMPLE-ARRAY': {
        if (!this.derives(actual, head)) return false;
        const [element = any, shape = any] = args;
        if (element !== any) {
          const leaf = element === w.cl('BIT') ? 'bit-vector'
            : this.derives(element, w.cl('CHARACTER')) || element === w.cl('BASE-CHAR') ? 'string' : 'vector';
          if (h.kind(value) !== leaf) return false;
        }
        if (op === 'VECTOR') return size(shape);
        if (shape === any) return true;
        if (h.kind(shape) === 'fixnum') return h.integerValue(shape) === 1n;
        const dims = unpack(w, shape);
        return dims.length === 1 && size(dims[0]);
      }
      default: return this.derives(actual, head);
    }
  }
}

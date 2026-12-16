import { Documented, tk } from '@go-go-golems/compiler-toolkit';
import { structureStart } from './structures.ts';
import { equal } from './equality.ts';
import { fromCore, type Bytecode, type Instruction } from './bytecode.ts';
import { mapCore } from './core-wire.ts';
import type { CoreProgram } from './core.ts';
import { decodeUnit, encodeUnit } from './unit-wire.ts';
import type { ArtifactLimits } from './artifact.ts';
import type { FormGraph, FormStages } from './backend.ts';
import type { FloatFormat, Word } from './heap.ts';
import { components, isPathname, pathname, type Path } from './pathnames.ts';
import type { World } from './world.ts';

type Slot = number;
type Template = { core: CoreProgram; bytecode?: Bytecode };
export type Unit = { program: Template; destination?: Slot };
export type Literal =
  | { kind: 'load-time-value'; readOnly: boolean }
  | { kind: 'pathname'; value: Path }
  | { kind: 'structure'; name: Slot; lineage: Slot[]; fields: Slot[];
      layout: { name: Slot; owner: Slot; type: Slot; fixed: boolean }[] }
  | { kind: 'integer'; value: bigint }
  | { kind: 'float'; value: number; format: FloatFormat }
  | { kind: 'ratio'; numerator: bigint; denominator: bigint }
  | { kind: 'component'; ratio: Slot; index: number }
  | { kind: 'complex'; real: Slot; imag: Slot }
  | { kind: 'character' | 'string' | 'bit-vector'; value: string }
  | { kind: 'octet-vector'; value: number[] }
  | { kind: 'symbol'; name: string; home?: string }
  | { kind: 'setter'; accessor: Slot }
  | { kind: 'pair' | 'vector' | 'array'; fields: Slot[] };

// The in-process compiler also caches its own verified lowering. This cache
// never crosses the artifact boundary. Copy its mutable lists and spans so
// callers can freely edit a graph after capture or instantiation.
function moveBytecode(code: Bytecode, move: (word: Word) => Word): Bytecode {
  function instruction(op: Instruction): Instruction {
    const out = { ...op, span: { ...op.span } };
    if ('name' in out) out.name = move(out.name);
    if (out.op === 'set' && typeof out.target === 'bigint') out.target = move(out.target);
    if (out.op === 'call' && out.direct !== undefined) out.direct = move(out.direct);
    if ('ids' in out) out.ids = out.ids.slice();
    if ('targets' in out) out.targets = out.targets.slice();
    return out;
  }
  return {
    bindings: code.bindings.map(b => ({ ...b, name: move(b.name) })),
    literals: code.literals.map(move),
    functions: code.functions.map(f => ({
      ...f, name: f.name === undefined ? undefined : move(f.name),
      captures: f.captures.slice(), required: f.required.slice(), optional: f.optional.slice(),
      keys: f.keys?.map(k => ({ ...k, keyword: move(k.keyword) })),
      instructions: f.instructions.map(instruction),
    })),
  };
}

function relocate(program: FormStages, move: (word: Word) => Word): FormStages {
  return { core: mapCore(program.core, move), bytecode: moveBytecode(program.bytecode, move) };
}

// Stages retained by an in-process compilation, including the implicit NIL
// that lowering TAGBODY can introduce.
export function snapshot<N extends FormStages>(graph: FormGraph<N>): FormStages {
  return { core: graph.get('core'), bytecode: graph.get('bytecode') };
}

export function link(program: Template, value: (slot: bigint) => Word): FormGraph {
  const graph = fromCore(mapCore(program.core, value));
  return program.bytecode ? graph.set('bytecode', moveBytecode(program.bytecode, value)) : graph;
}

export type LoadForms = { create: FormStages; initialize?: FormStages; readOnly?: boolean };
type Step = { unit: Unit; uses: Set<Slot>; requires: Step[]; prefers: Step[] };
type Product = { create: Step; initialize?: Step };

/** The compiler must initialize dependencies before use whenever possible.
 * Condense cycles of initialization, then order creation inside each cycle.
 * The toolkit's SCC order visits dependencies first and uses an explicit stack. */
function* ordered(products: Map<Slot, Product>, literals: Literal[], first: number) {
  const steps: Step[] = [];
  for (const { create, initialize } of products.values()) {
    steps.push(create);
    if (initialize) {
      initialize.requires.push(create);
      steps.push(initialize);
    }
  }
  for (const step of steps) {
    // A reference can occur inside data, including a cyclic cons or a
    // typed structure. Slots from earlier consumers are already complete.
    for (const slot of step.uses) {
      if (slot < first) continue;
      const product = products.get(slot);
      if (product) {
        step.requires.push(product.create);
        if (product.initialize && product.initialize !== step) step.prefers.push(product.initialize);
        continue;
      }
      const literal = literals[slot];
      if ('fields' in literal) for (const child of literal.fields) step.uses.add(child);
      if (literal.kind === 'structure') for (const field of literal.layout) step.uses.add(field.type);
    }
    if (step.requires.includes(step)) throw Error('circular creation forms');
  }
  const succ = (step: Step) => step.requires.concat(step.prefers);
  for (const group of tk.std.scc(tk.view.graph({ nodes: steps, succ }))) {
    if (group.length === 1) { yield group[0].unit; continue; }
    const members = new Set(group);
    const required = (step: Step) => step.requires.filter(s => members.has(s));
    for (const part of tk.std.scc(tk.view.graph({ nodes: group, succ: required }))) {
      if (part.length > 1) throw Error('circular creation forms');
      yield part[0].unit;
    }
  }
}

export class UnitBuilder {
  private readonly world: World;
  private readonly file: string;
  private readonly ids = new Map<Word, Slot>();
  private readonly units: Unit[] = [];
  private readonly literals: Literal[] = [];

  constructor(world: World, file: string) {
    this.world = world;
    this.file = file;
  }

  /** Snapshot while the caller still owns the source roots. The first encounter
   * of an object fixes its contents and identity for the entire file. */
  add<N extends FormStages>(graph: FormGraph<N>, external?: (word: Word) => LoadForms | undefined): void {
    const program = snapshot(graph);
    const pending: Word[] = [], first = this.ids.size;
    const products = new Map<Slot, Product>();
    const ref = (word: Word): Slot => {
      const known = this.ids.get(word);
      if (known !== undefined) return known;
      const id = this.ids.size;
      this.ids.set(word, id);
      pending.push(word);
      return id;
    };
    const prepare = (code: FormStages, destination?: Slot): Step => {
      const uses = new Set<Slot>();
      const program = relocate(code, word => {
        const slot = ref(word);
        uses.add(slot);
        return BigInt(slot);
      });
      return { unit: { program, destination }, uses, requires: [], prefers: [] };
    };
    const unit = relocate(program, word => BigInt(ref(word)));
    // Reserve IDs before following edges. The loop includes literals in the
    // generated forms. A self-reference resolves to the same destination.
    for (const word of pending) {
      const slot = this.ids.get(word)!;
      if (this.literals[slot]) continue;
      const forms = external?.(word);
      if (!forms) {
        this.literals[slot] = this.capture(word, slot, ref);
        continue;
      }
      this.literals[slot] = { kind: 'load-time-value', readOnly: forms.readOnly ?? false };
      const create = prepare(forms.create, slot);
      const initialize = forms.initialize && prepare(forms.initialize);
      products.set(slot, { create, initialize });
    }
    if (products.size) for (const step of ordered(products, this.literals, first)) this.units.push(step);
    this.units.push({ program: unit });
  }

  private capture(word: Word, slot: Slot, ref: (w: Word) => Slot): Literal {
    const h = this.world.heap;
    const kind = h.kind(word);
    switch (kind) {
      case 'fixnum': case 'integer': return { kind: 'integer', value: h.integerValue(word) };
      case 'float': return { kind, value: h.floatValue(word), format: h.floatFormat(word) };
      case 'ratio': {
        const numerator = h.get(word, 0), denominator = h.get(word, 1);
        // Heap.ratio constructs both integers internally. Project a shared
        // bignum from its owner even if an earlier unit named the integer first.
        for (const [index, part] of [numerator, denominator].entries())
          if (h.kind(part) === 'integer') this.literals[ref(part)] = { kind: 'component', ratio: slot, index };
        return { kind, numerator: h.integerValue(numerator), denominator: h.integerValue(denominator) };
      }
      case 'complex': return { kind, real: ref(h.get(word, 0)), imag: ref(h.get(word, 1)) };
      case 'character': return { kind, value: h.characterValue(word) };
      case 'string': return { kind, value: h.text(word) };
      case 'octet-vector': return { kind, value: h.octets(word) };
      case 'bit-vector': {
        let value = '';
        const length = h.length(word);
        for (let i = 0; i < length; i++) value += h.get(word, i) ? '1' : '0';
        return { kind, value };
      }
      case 'symbol': {
        const sym = this.world.symbol(word);
        return sym.accessor === undefined
          ? { kind, name: sym.name, home: sym.home?.name }
          : { kind: 'setter', accessor: ref(sym.accessor) };
      }
      case 'pair': case 'vector': case 'array':
        return { kind, fields: Array.from({ length: h.length(word) }, (_, i) => ref(h.get(word, i))) };
      case 'record':
        if (isPathname(this.world, word)) return { kind: 'pathname', value: components(this.world, word) };
        {
          const d = this.world.structures.of(word);
          if (!d) {
            const tag = h.length(word) ? h.get(word, 0) : undefined;
            const name = tag !== undefined && h.kind(tag) === 'symbol' ? ' ' + this.world.symbol(tag).name : '';
            throw Error(this.file + ': cannot save record literal' + name);
          }
          return {
            kind: 'structure', name: ref(d.name), lineage: d.lineage.map(ref),
            layout: d.fields.map(f => ({ name: ref(f.name), owner: ref(f.owner), type: ref(f.type), fixed: f.fixed })),
            fields: d.fields.map((_, i) => ref(h.get(word, structureStart + i))),
          };
        }
      case 'closure': case 'cell': case 'weak':
        throw Error('cannot save ' + kind + ' literal');
    }
  }

  finish(): CompiledFile {
    return new CompiledFile(this.file, this.units.slice(), this.literals.slice());
  }
}

type Summary = { file: string; units: number; literals: number; initializers: number };

/** Verified Core templates and a shared literal graph. No reader, heap or session is retained. */
export class CompiledFile extends Documented<Summary> {
  readonly file: string;
  private readonly units: Unit[];
  private readonly literals: Literal[];

  constructor(file: string, units: Unit[], literals: Literal[]) {
    super();
    this.file = file;
    this.units = units;
    this.literals = literals;
    this.doc(({ params }) => ({ summary: params.file + ' has ' + params.units + ' units and ' + params.literals + ' literal slots.' }));
  }

  /** Transfer only Core and literal data. Code is lowered in the receiving world. */
  encode(): Uint8Array { return encodeUnit(this.file, this.units, this.literals); }

  /** Check every template and reference before allowing any instantiation. */
  static decode(bytes: Uint8Array, limits?: ArtifactLimits): CompiledFile {
    const { file, units, literals } = decodeUnit(bytes, limits);
    return new CompiledFile(file, units, literals);
  }

  protected settings() { return this.describe(); }
  describe(): Summary {
    return { file: this.file, units: this.units.length, literals: this.literals.length,
      initializers: this.units.filter(unit => unit.destination !== undefined).length };
  }

  /** Link just before each visit. An earlier unit can establish a package
   * required by a later one. An initializer needs the visitor's packet to
   * fill its slot. Retain any escaping values in the target world. */
  instantiate(world: World, visit: (graph: FormGraph) => void | readonly Word[]): void {
    const h = world.heap;
    const loaded = new Map<Slot, Word>();
    const pending: { shell: Word; fields: Slot[]; offset: number }[] = [];
    const specs: { expected: Word; actual: Word }[] = [];
    const types: { slot: Slot; actual: Word }[] = [];
    const load = (slot: Slot): Word => {
      const known = loaded.get(slot);
      if (known !== undefined) return known;
      const literal = this.literals[slot];
      if (!literal) throw Error('unknown compiled literal slot');
      let word: Word;
      switch (literal.kind) {
        case 'load-time-value': throw Error('uninitialized load-time result slot');
        case 'pathname': word = pathname(world, literal.value); break;
        case 'integer': word = h.integer(literal.value); break;
        case 'ratio': word = h.ratio(literal.numerator, literal.denominator); break;
        case 'component': word = h.get(load(literal.ratio), literal.index); break;
        case 'complex': word = h.complex(load(literal.real), load(literal.imag)); break;
        case 'float': word = h.float(literal.value, literal.format); break;
        case 'character': word = h.character(literal.value); break;
        case 'string': word = h.string(literal.value); break;
        case 'octet-vector': word = h.fromOctets(literal.value); break;
        case 'bit-vector': word = h.bits(literal.value); break;
        case 'symbol': {
          if (literal.home === undefined) {
            word = world.uninterned(literal.name);
            break;
          }
          const home = world.package(literal.home);
          word = home.intern(literal.name);
          // INTERN may find an inherited or imported symbol. Binding to it
          // would collapse distinct names in a target with different shadows.
          if (world.symbol(word).home !== home)
            throw Error('symbol home mismatch for ' + literal.home + '::' + literal.name);
          break;
        }
        case 'setter': word = world.setter(load(literal.accessor)); break;
        case 'structure': {
          // The earlier definition has already run. Never replay a constructor
          // or copy a class identity from the compiler's heap.
          const name = load(literal.name), d = world.structures.get(name);
          if (!d || d.shape !== 'record' || literal.lineage.length !== d.lineage.length ||
              literal.lineage.some((base, i) => load(base) !== d.lineage[i]) ||
              literal.fields.length !== d.fields.length || literal.layout.length !== d.fields.length ||
              literal.layout.some(({ name, owner, fixed }, i) => load(name) !== d.fields[i].name ||
                load(owner) !== d.fields[i].owner || fixed !== d.fields[i].fixed))
            throw Error('incompatible structure layout for ' + world.symbol(name).name);
          word = h.allocate('record', [name, d.identity, ...Array<Word>(d.fields.length).fill(world.nil)]);
          loaded.set(slot, word);
          pending.push({ shell: word, offset: structureStart, fields: literal.fields });
          // Type syntax can itself be a list. Compare only after the pending
          // shells of this unit have been populated.
          literal.layout.forEach(({ type }, i) => types.push({ slot: type, actual: d.fields[i].type }));
          return word;
        }
        case 'pair': case 'vector': case 'array':
          word = h.allocate(literal.kind, Array<Word>(literal.fields.length).fill(world.nil));
          pending.push({ shell: word, fields: literal.fields, offset: 0 });
          break;
      }
      loaded.set(slot, word);
      return word;
    };

    const release = h.roots(() => loaded.values());
    try {
      for (const { program, destination } of this.units) {
        if (destination !== undefined &&
            (this.literals[destination]?.kind !== 'load-time-value' || loaded.has(destination)))
          throw Error('invalid load-time result slot');
        const graph = link(program, slot => load(Number(slot)));
        while (pending.length || types.length) {
          while (pending.length) {
            const { shell, fields, offset } = pending.pop()!;
            for (let i = 0; i < fields.length; i++) h.set(shell, i + offset, load(fields[i]));
          }
          // Type syntax can itself refer to a structure. Defer even this
          // edge to avoid recursion through a long descriptor chain.
          while (types.length) {
            const { slot, actual } = types.pop()!;
            specs.push({ expected: load(slot), actual });
          }
        }
        for (const { expected, actual } of specs)
          if (!equal(world, 'EQUAL', expected, actual)) throw Error('incompatible structure slot type');
        specs.length = 0;
        const packet = visit(graph);
        if (destination !== undefined) {
          if (!packet) throw Error('missing value packet for load-time initializer');
          loaded.set(destination, packet[0] ?? world.nil);
        }
      }
    } finally {
      release();
    }
  }
}

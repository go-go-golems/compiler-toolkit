import { Collection, Documented } from '@go-go-golems/compiler-toolkit';
import { Heap } from './heap.ts';
import type { Word } from './heap.ts';
import { arrayConstants } from './arrays.ts';
import { floatConstants } from './float-formats.ts';
import { integerConstants } from './integers.ts';
import { Types } from './types.ts';
import { standardNames } from './names.ts';
import { Readtables } from './readtables.ts';
import type { Readtable } from './readtable.ts';

/** A bound cell may contain NIL. Bindings carry independent invalidation tokens. */
export class Cell {
  private content?: Word | (() => Word);
  private revision = 0;
  private readonly label: string;
  private immutable?: 'self' | 'constant';
  get constant() { return this.immutable !== undefined; }
  private roots?: Set<Cell>;
  constructor(label: string, roots?: Set<Cell>, constant?: Word) {
    this.label = label;
    this.roots = roots;
    if (constant !== undefined) this.immutable = 'self';
    this.content = constant;
  }
  /** @internal Change reachability without changing the definition version. */
  publish(roots?: Set<Cell>) {
    this.roots?.delete(this);
    this.roots = roots;
    if (this.reference !== undefined && this.immutable !== 'self') roots?.add(this);
  }
  get bound() { return this.content !== undefined; }
  get version() { return this.revision; }
  /** @internal Edges visited by the collector must never force allocation. */
  get reference() { return typeof this.content === 'bigint' ? this.content : undefined; }
  get(): Word {
    if (this.content === undefined) throw Error('unbound ' + this.label);
    if (typeof this.content === 'function') {
      this.content = this.content();
      this.roots?.add(this);
    }
    return this.content;
  }
  set(word: Word): this {
    if (this.constant) throw Error('cannot set constant ' + this.label);
    this.content = word;
    this.roots?.add(this);
    this.revision++;
    return this;
  }
  /** @internal A deferred initializer may capture host data only. Low-level
   * worlds can read and link without allocating the unused float library. */
  defineConstant(word: Word | (() => Word)): this {
    if (this.constant) throw Error('cannot set constant ' + this.label);
    this.content = word;
    this.revision++;
    if (typeof word === 'function') this.roots?.delete(this);
    else this.roots?.add(this);
    this.immutable = 'constant';
    return this;
  }
  clear(): this {
    if (this.constant) throw Error('cannot clear constant ' + this.label);
    this.content = undefined;
    this.roots?.delete(this);
    this.revision++;
    return this;
  }
}

type SymbolIndex = { heap: Heap; live: Set<Cell>; records: Map<Word, LispSymbol> };

export class LispSymbol {
  readonly name: string;
  readonly word: Word;
  home?: LispPackage;
  readonly value: Cell;
  readonly function: Cell;
  special = false;
  notinline = false;
  private roots?: Set<Cell>;
  private readonly index: SymbolIndex;
  private owners = 0;
  private detach?: () => void;
  private definitions?: Map<string, Cell>;
  private definition(kind: string) {
    const defs = this.definitions ??= new Map();
    let cell = defs.get(kind);
    if (!cell) defs.set(kind, cell = new Cell(kind + ' ' + this.name, this.roots));
    return cell;
  }
  get typeExpander() { return this.definition('type expander'); }
  get plist() { return this.definition('property list'); }
  get macro() { return this.definition('macro'); }
  get compilerMacro() { return this.definition('compiler macro'); }
  get symbolMacro() { return this.definition('symbol macro'); }
  get setfExpander() { return this.definition('place expander'); }
  /** @internal */
  setter(create: () => Word) {
    const writer = this.definition('writer');
    if (!writer.bound) writer.set(create());
    return writer.get();
  }
  /** Present on the internal function identity for (SETF accessor). */
  get accessor(): Word | undefined { return this.definitions?.get('accessor')?.get(); }
  set accessor(name: Word) { this.definition('accessor').set(name); }
  private *cells() {
    yield this.value;
    yield this.function;
    if (this.definitions) yield* this.definitions.values();
  }
  private *references() {
    for (const cell of this.cells()) {
      const edge = cell.reference;
      if (edge !== undefined) yield edge;
    }
  }
  /** @internal A package or the world itself has acquired an entry.
   * Bound cells can now be visited directly, skipping every empty name. */
  acquire() {
    if (this.owners++ > 0) return;
    const roots = this.index.live;
    this.detach?.();
    this.detach = undefined;
    this.roots = roots;
    for (const cell of this.cells()) cell.publish(roots);
  }
  /** @internal On losing its last entry a symbol can still be reachable
   * through a value, a closure or a host root. Its cells become edges. */
  release() {
    if (--this.owners > 0) return;
    this.roots = undefined;
    for (const cell of this.cells()) cell.publish();
    this.trace();
  }
  /** @internal Enroll a newly created or newly uninterned name. */
  trace() {
    const { heap, records } = this.index;
    this.detach = heap.attach(this.word, () => this.references(), () => { records.delete(this.word); });
  }
  constructor(name: string, word: Word, constant: boolean, index: SymbolIndex) {
    this.index = index;
    this.name = name;
    this.word = word;
    this.value = new Cell('variable ' + name, undefined, constant ? word : undefined);
    this.function = new Cell('function ' + name);
  }
}

type Status = 'internal' | 'external' | 'inherited';
type Create = (name: string, keyword: boolean) => LispSymbol;

export class LispPackage extends Documented {
  readonly name: string;
  readonly nicknames: readonly string[];
  private readonly world: World;
  private readonly create: Create;
  private readonly present = new Map<string, Word>();
  private readonly external = new Set<string>();
  private readonly shadows = new Set<string>();
  private readonly uses = new Set<LispPackage>();
  private readonly users = new Set<LispPackage>();

  constructor(world: World, name: string, aliases: string[], create: Create) {
    super();
    this.world = world;
    this.name = name;
    this.nicknames = aliases;
    this.create = create;
  }
  describe() {
    return { name: this.name, nicknames: [...this.nicknames], uses: [...this.uses].map(p => p.name),
      present: [...this.present.keys()], external: [...this.external], shadows: [...this.shadows] };
  }
  private conflict(name: string): never { throw Error('name conflict in ' + this.name + ' for ' + name); }
  private inherited(name: string): Word | undefined {
    let result: Word | undefined;
    for (const source of this.uses) {
      if (!source.external.has(name)) continue;
      const word = source.present.get(name)!;
      if (result !== undefined && result !== word) this.conflict(name);
      result = word;
    }
    return result;
  }
  private checkIncoming(name: string, word: Word) {
    if (this.shadows.has(name)) return;
    const existing = this.find(name);
    if (existing !== undefined && existing !== word) this.conflict(name);
  }
  find(name: string) { return this.present.get(name) ?? this.inherited(name); }
  status(name: string): Status | undefined {
    if (this.external.has(name)) return 'external';
    if (this.present.has(name)) return 'internal';
    return this.inherited(name) === undefined ? undefined : 'inherited';
  }
  private install(symbol: LispSymbol) {
    if (!this.present.has(symbol.name)) symbol.acquire();
    this.present.set(symbol.name, symbol.word);
    symbol.home ??= this;
    return symbol.word;
  }
  private fresh(name: string) {
    const keyword = this.name === 'KEYWORD';
    const word = this.install(this.create(name, keyword));
    if (keyword) this.external.add(name);
    return word;
  }
  intern(name: string): Word { return this.find(name) ?? this.fresh(name); }
  use(other: LispPackage): this {
    if (other.world !== this.world || other.name === 'KEYWORD' || this.name === 'KEYWORD')
      throw Error('invalid package use');
    if (this === other || this.uses.has(other)) return this;
    for (const name of other.external) this.checkIncoming(name, other.present.get(name)!);
    this.uses.add(other);
    other.users.add(this);
    return this;
  }
  unuse(other: LispPackage): this {
    this.uses.delete(other);
    other.users.delete(this);
    return this;
  }
  import(word: Word): this {
    const symbol = this.world.symbol(word);
    const existing = this.find(symbol.name);
    if (existing !== undefined && word !== existing) this.conflict(symbol.name);
    this.install(symbol);
    return this;
  }
  export(word: Word): this {
    const symbol = this.world.symbol(word);
    const name = symbol.name;
    if (this.find(name) !== word) throw Error('inaccessible symbol ' + name);
    for (const user of this.users) user.checkIncoming(name, word);
    this.install(symbol);
    this.external.add(name);
    return this;
  }
  unexport(word: Word): this {
    const name = this.world.symbol(word).name;
    if (this.find(name) !== word) throw Error('inaccessible symbol ' + name);
    this.external.delete(name);
    return this;
  }
  shadow(name: string): this {
    if (!this.present.has(name)) this.fresh(name);
    this.shadows.add(name);
    return this;
  }
  shadowingImport(word: Word): this {
    const symbol = this.world.symbol(word);
    const old = this.present.get(symbol.name);
    if (old !== undefined && old !== word) this.remove(this.world.symbol(old));
    this.install(symbol);
    this.shadows.add(symbol.name);
    return this;
  }
  private remove(symbol: LispSymbol) {
    this.external.delete(symbol.name);
    this.shadows.delete(symbol.name);
    this.present.delete(symbol.name);
    if (symbol.home === this) symbol.home = undefined;
    symbol.release();
  }
  unintern(word: Word): boolean {
    const symbol = this.world.symbol(word);
    if (this.present.get(symbol.name) !== word) return false;
    if (this.shadows.has(symbol.name)) this.inherited(symbol.name); // check the now-visible set
    this.remove(symbol);
    return true;
  }
}

let nextSymbol = 9n;
export class World extends Documented {
  readonly nil = 1n;
  readonly t = 5n;
  readonly heap: Heap;
  readonly types: Types;
  readonly readtables = new Readtables(this);
  get readtable() { return this.readtables.current(); }
  set readtable(table: Readtable) { this.readtables.replace(table); }
  current: LispPackage;
  private readonly canonical = new Map<string, LispPackage>();
  private readonly view = new Collection('unknown package', this.canonical, p => p.name);
  private readonly aliases = new Map<string, LispPackage>();
  private readonly symbols: SymbolIndex;
  private readonly standard: LispPackage;
  private readonly keywords: LispPackage;

  constructor(heap = new Heap()) {
    super();
    this.heap = heap;
    this.symbols = { heap, records: new Map(), live: new Set() };
    this.standard = this.makePackage('COMMON-LISP', 'CL');
    this.keywords = this.makePackage('KEYWORD');
    this.makePackage('CTK'); // private reader syntax
    for (const name of standardNames) {
      const word = name === 'NIL' ? this.nil : name === 'T' ? this.t : undefined;
      if (word !== undefined) {
        const symbol = new LispSymbol(name, word, true, this.symbols);
        this.symbols.records.set(word, symbol);
        symbol.acquire(); // NIL and T have world lifetime, even without a package
        this.standard.import(word);
      }
      this.standard.export(this.standard.intern(name));
    }
    this.current = this.makePackage('COMMON-LISP-USER', 'CL-USER').use(this.standard);
    this.types = new Types(this);
    const { live } = this.symbols;
    heap.roots(function* () { for (const cell of live) yield cell.get(); });
    integerConstants(this);
    floatConstants(this);
    arrayConstants(this);
    this.doc({ summary: 'One live Lisp namespace with independent value and function definitions.' });
  }
  /** Count actual symbol records. The identifier counter includes retired names. */
  describe() {
    let withoutHome = 0;
    for (const symbol of this.symbols.records.values()) if (!symbol.home) withoutHome++;
    return { packages: this.canonical.size, symbols: this.symbols.records.size, withoutHome };
  }
  packages() { return this.view; }
  package(name: string) { return this.aliases.get(name) ?? this.view.get(name); }
  makePackage(name: string, ...nicknames: string[]): LispPackage {
    const names = new Set([name, ...nicknames]);
    for (const key of names) if (this.aliases.has(key)) throw Error('duplicate package ' + key);
    const pkg = new LispPackage(this, name, nicknames, (n, k) => this.fresh(n, k));
    this.canonical.set(name, pkg);
    for (const key of names) this.aliases.set(key, pkg);
    return pkg;
  }
  private fresh(name: string, keyword: boolean) {
    const word = nextSymbol;
    nextSymbol += 4n;
    const symbol = new LispSymbol(name, word, keyword, this.symbols);
    this.symbols.records.set(word, symbol);
    return symbol;
  }
  symbol(word: Word) {
    const symbol = this.symbols.records.get(word);
    if (!symbol) throw Error('unknown symbol ' + word);
    return symbol;
  }
  cl(name: string) {
    const word = this.standard.find(name);
    if (word === undefined || this.standard.status(name) !== 'external') throw Error('unknown CL name ' + name);
    return word;
  }
  keyword(name: string) { return this.keywords.intern(name); }
  intern(name: string, pkg = this.current) { return pkg.intern(name); }
  uninterned(name: string) {
    const symbol = this.fresh(name, false);
    symbol.trace();
    return symbol.word;
  }
  setter(accessor: Word) {
    const symbol = this.symbol(accessor);
    return symbol.setter(() => {
      const name = this.uninterned('(SETF ' + symbol.name + ')');
      this.symbol(name).accessor = accessor;
      return name;
    });
  }
  retain(word: Word) {
    const detach = this.heap.roots(() => [word]);
    let active = true;
    return {
      get() { if (!active) throw Error('released root'); return word; },
      release() { detach(); active = false; },
    };
  }
}

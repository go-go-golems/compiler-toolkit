import { Collection, Documented } from '@go-go-golems/compiler-toolkit';
import { Heap } from './heap.ts';
import { entries, flag, id, list, oneOf, optional, row, text, unique, value, type Read, type Ref } from './wire.ts';
import { fault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import { arrayConstants } from './arrays.ts';
import { floatConstants } from './float-formats.ts';
import { integerConstants } from './integers.ts';
import { Structures } from './structures.ts';
import { Types } from './types.ts';
import { standardNames } from './names.ts';
import { Readtables } from './readtables.ts';
import type { Readtable } from './readtable.ts';

type SavedCell = { word?: Word; constant?: 'self' | 'constant'; deferred: boolean; version: number };
const cell = row<SavedCell>({
  word: optional(value), constant: optional(oneOf('self', 'constant')), deferred: flag, version: id,
});
type SymbolState = {
  value: SavedCell; fn: SavedCell; definitions: Map<string, SavedCell>;
  special: boolean; declaration: boolean; notinline: boolean; home?: number;
};
const symbolState = row<SymbolState>({
  value: cell, fn: cell, definitions: entries(text, cell), special: flag,
  declaration: flag, notinline: flag, home: optional(id),
});
type PackageState = {
  name: string; aliases: string[]; documentation?: string; present: Word[];
  external: Set<string>; shadows: Set<string>; uses: number[]; handle?: Word; registered: boolean;
};
const packageState = row<PackageState>({
  name: text, aliases: list(text), documentation: optional(text), present: list(value),
  external: unique(text), shadows: unique(text), uses: list(id), handle: optional(value), registered: flag,
});
const namespace = row<{ packages: PackageState[]; symbols: Map<Word, SymbolState> }>({
  packages: list(packageState), symbols: entries(value, symbolState),
});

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
  /** @internal Deferred constants belong to the kernel, not the serializer. */
  save(): SavedCell {
    return { word: this.reference, constant: this.immutable,
      deferred: typeof this.content === 'function', version: this.revision };
  }
  /** @internal Restore without invoking a user setter or a deferred initializer. */
  restore(saved: SavedCell) {
    if (saved.deferred && (typeof this.content !== 'function' || saved.word !== undefined))
      throw Error('missing deferred constant ' + this.label);
    if (!saved.deferred) this.content = saved.word;
    this.immutable = saved.constant;
    this.revision = saved.version;
    this.publish(this.roots);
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
  declaration = false;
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
  get methodCombination() { return this.definition('method combination'); }
  get typeExpander() { return this.definition('type expander'); }
  documentation(kind: string) { return this.definition('documentation ' + kind); }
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
  /** @internal A symbol can own more than its value and function bindings. */
  save(home?: number): SymbolState {
    const definitions = new Map<string, SavedCell>();
    for (const [key, cell] of this.definitions ?? []) definitions.set(key, cell.save());
    return { value: this.value.save(), fn: this.function.save(), definitions, home,
      special: this.special, declaration: this.declaration, notinline: this.notinline };
  }
  /** @internal Packages have already acquired their symbols. */
  restore(state: SymbolState, home?: LispPackage) {
    this.home = home;
    this.special = state.special;
    this.declaration = state.declaration;
    this.notinline = state.notinline;
    this.value.restore(state.value);
    this.function.restore(state.fn);
    for (const [key, c] of this.definitions ?? []) if (!state.definitions.has(key)) {
      c.publish();
      this.definitions!.delete(key);
    }
    for (const [key, c] of state.definitions) this.definition(key).restore(c);
  }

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
export type ResolveConflict = (pkg: LispPackage, existing: Word, incoming: Word) => void;
type Create = (name: string, keyword: boolean) => LispSymbol;

export class LispPackage extends Documented {
  private names: { name: string; aliases: readonly string[] };
  get name() { return this.names.name; }
  get nicknames() { return this.names.aliases; }
  documentation?: string;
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
    this.names = { name, aliases: [...new Set(aliases)] };
    this.create = create;
  }
  describe() {
    return { name: this.name, nicknames: [...this.nicknames], uses: [...this.uses].map(p => p.name),
      present: [...this.present.keys()], external: [...this.external], shadows: [...this.shadows] };
  }
  /** @internal Preserve present identities separately from package membership.
   * An imported symbol can be present in several packages, or have no home. */
  save(ids: Map<LispPackage, number>, handle?: Word): PackageState {
    return { name: this.name, aliases: [...this.nicknames], documentation: this.documentation,
      present: [...this.present.values()], external: this.external, shadows: this.shadows,
      uses: this.used().map(p => ids.get(p)!), handle, registered: this.world.registered(this) };
  }
  /** @internal Restore memberships before resolving use edges. */
  restore(state: PackageState) {
    this.documentation = state.documentation;
    for (const word of state.present) {
      const symbol = this.world.symbol(word);
      if (this.present.has(symbol.name)) throw Error('duplicate symbol in package image');
      this.install(symbol);
    }
    for (const name of state.external) {
      if (!this.present.has(name)) throw Error('missing exported symbol in image');
      this.external.add(name);
    }
    for (const name of state.shadows) {
      if (!this.present.has(name)) throw Error('missing shadowing symbol in image');
      this.shadows.add(name);
    }
  }

  /** @internal World updates the corresponding indices. */
  rename(name: string, aliases: string[]) { this.names = { name, aliases: [...new Set(aliases)] }; }
  /** @internal Detach all graph edges and release each symbol exactly once. */
  unlink() {
    for (const source of this.uses) this.unuse(source);
    for (const user of this.users) user.unuse(this);
    for (const word of this.present.values()) this.remove(this.world.symbol(word));
  }
  used() { return [...this.uses]; }
  usedBy() { return [...this.users]; }
  shadowingSymbols() { return Array.from(this.shadows, n => this.present.get(n)!); }
  *accessible(): IterableIterator<[Word, Status]> {
    for (const [name, word] of this.present) yield [word, this.external.has(name) ? 'external' : 'internal'];
    const seen = new Set(this.present.keys());
    for (const source of this.uses) for (const name of source.external) {
      if (seen.has(name)) continue;
      seen.add(name);
      yield [source.present.get(name)!, 'inherited'];
    }
  }
  private problem(message: string): never {
    fault(message, 'PACKAGE-ERROR', { PACKAGE: this.world.packageWord(this) });
  }
  private conflict(name: string): never { this.problem('name conflict in ' + this.name + ' for ' + name); }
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
  private checkIncoming(name: string, word: Word, pending?: Word) {
    if (this.shadows.has(name)) return;
    const existing = this.find(name) ?? pending;
    if (existing !== word) return existing;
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
  /** Check an entire batch before publishing a new use edge. CONTINUE
   * keeps the first accessible identity as an explicit shadow. */
  useAll(sources: readonly LispPackage[], recover?: ResolveConflict): this {
    const incoming = new Map<string, Word>(), keep = new Set<Word>();
    for (const source of sources) {
      if (source.world !== this.world || source.name === 'KEYWORD' || this.name === 'KEYWORD')
        this.problem('invalid package use');
      if (source === this || this.uses.has(source)) continue;
      for (const name of source.external) {
        const word = source.present.get(name)!;
        const existing = this.checkIncoming(name, word, incoming.get(name));
        if (existing !== undefined) {
          if (!recover) this.conflict(name);
          if (!keep.has(existing)) recover(this, existing, word);
          keep.add(existing);
        }
        if (!incoming.has(name)) incoming.set(name, word);
      }
    }
    for (const word of keep) this.shadowingImport(word);
    for (const source of sources) if (source !== this) {
      this.uses.add(source);
      source.users.add(this);
    }
    return this;
  }
  use(other: LispPackage) { return this.useAll([other]); }
  unuse(other: LispPackage): this {
    this.uses.delete(other);
    other.users.delete(this);
    return this;
  }
  importAll(words: readonly Word[], recover?: ResolveConflict): this {
    const incoming = new Map<string, Word>(), shadow = new Set<Word>();
    for (const word of words) {
      const { name } = this.world.symbol(word);
      const existing = incoming.get(name) ?? this.find(name);
      if (existing !== undefined && existing !== word) {
        if (!recover) this.conflict(name);
        recover(this, existing, word);
        shadow.add(word);
      }
      incoming.set(name, word);
    }
    for (const word of incoming.values()) {
      if (shadow.has(word)) this.shadowingImport(word);
      else this.install(this.world.symbol(word));
    }
    return this;
  }
  import(word: Word) { return this.importAll([word]); }
  exportAll(words: readonly Word[], recover?: ResolveConflict): this {
    const resolutions = new Map<LispPackage, Set<Word>>();
    for (const word of words) {
      const { name } = this.world.symbol(word);
      if (this.find(name) !== word) this.problem('inaccessible symbol ' + name);
      for (const user of this.users) {
        const existing = user.checkIncoming(name, word);
        if (existing === undefined) continue;
        if (!recover) return user.conflict(name);
        recover(user, existing, word);
        let keep = resolutions.get(user);
        if (!keep) resolutions.set(user, keep = new Set());
        keep.add(existing);
      }
    }
    for (const [user, keep] of resolutions) for (const word of keep) user.shadowingImport(word);
    for (const word of words) {
      const symbol = this.world.symbol(word);
      this.install(symbol);
      this.external.add(symbol.name);
    }
    return this;
  }
  export(word: Word) { return this.exportAll([word]); }
  unexportAll(words: readonly Word[]): this {
    const names = words.map(word => {
      const { name } = this.world.symbol(word);
      if (this.find(name) !== word) this.problem('inaccessible symbol ' + name);
      return name;
    });
    for (const name of names) this.external.delete(name);
    return this;
  }
  unexport(word: Word) { return this.unexportAll([word]); }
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
  readonly structures: Structures;
  readonly readtables = new Readtables(this);
  get readtable() { return this.readtables.current(); }
  set readtable(table: Readtable) { this.readtables.replace(table); }
  private initial?: LispPackage;
  private packageBinding?: Word;
  private readonly handles = new Map<LispPackage, Word>();
  private readonly packageObjects = new Map<Word, LispPackage>();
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
    this.structures = new Structures(this);
    const { live } = this.symbols;
    const { handles, canonical } = this;
    heap.worldRoots(function* () {
      for (const cell of live) yield cell.get();
      for (const [pkg, word] of handles) if (canonical.get(pkg.name) === pkg) yield word;
    });
    // History variables have value cells even in a batch session. Repl
    // alone advances the three histories after each complete input form.
    for (const name of ['*', '**', '***', '/', '//', '///', '+', '++', '+++', '-']) {
      const symbol = this.symbol(this.cl(name));
      symbol.special = true;
      symbol.value.set(this.nil);
    }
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
  /** Upgrade the host fallback to a special cell only when installing the VM. */
  installCurrentPackage() {
    if (this.packageBinding !== undefined) return;
    const name = this.cl('*PACKAGE*'), symbol = this.symbol(name);
    symbol.special = true;
    symbol.value.set(this.packageWord(this.initial!));
    this.packageBinding = name;
    this.initial = undefined;
  }
  currentPackage(lookup?: (name: Word) => Word): LispPackage {
    const name = this.packageBinding;
    if (name === undefined) return this.initial!;
    return this.packageOf(lookup ? lookup(name) : this.symbol(name).value.get());
  }
  get current() { return this.currentPackage(); }
  set current(pkg: LispPackage) {
    if (this.packageBinding === undefined) this.initial = pkg;
    else this.symbol(this.packageBinding).value.set(this.packageWord(pkg));
  }
  packageWord(pkg: LispPackage): Word {
    const known = this.handles.get(pkg);
    if (known !== undefined) return known;
    if (!this.registered(pkg)) throw Error('unregistered package ' + pkg.name);
    const word = this.heap.allocate('record', [this.cl('PACKAGE')]);
    return this.packageHandle(pkg, word);
  }
  private packageHandle(pkg: LispPackage, word: Word) {
    this.handles.set(pkg, word);
    this.packageObjects.set(word, pkg);
    this.heap.attach(word, () => [], () => {
      if (this.handles.get(pkg) === word) this.handles.delete(pkg);
      this.packageObjects.delete(word);
    });
    return word;
  }
  packageObject(word: Word) { return this.packageObjects.get(word); }
  packageOf(word: Word): LispPackage {
    return this.packageObject(word) ?? typeFault(this, word, 'PACKAGE', 'expected a package');
  }
  registered(pkg: LispPackage) { return this.canonical.get(pkg.name) === pkg; }
  findPackage(name: string) { return this.aliases.get(name); }
  private checkNames(name: string, nicknames: readonly string[], replacing?: LispPackage) {
    for (const key of [name, ...nicknames]) {
      const previous = this.aliases.get(key);
      if (previous && previous !== replacing)
        fault('duplicate package ' + key, 'PACKAGE-ERROR', { PACKAGE: this.packageWord(previous) });
    }
  }
  private register(pkg: LispPackage) {
    this.canonical.set(pkg.name, pkg);
    this.aliases.set(pkg.name, pkg);
    for (const alias of pkg.nicknames) this.aliases.set(alias, pkg);
    return pkg;
  }
  private unregister(pkg: LispPackage) {
    this.canonical.delete(pkg.name);
    this.aliases.delete(pkg.name);
    for (const alias of pkg.nicknames) this.aliases.delete(alias);
  }
  renamePackage(pkg: LispPackage, name: string, ...nicknames: string[]) {
    if (!this.registered(pkg)) throw Error('unregistered package ' + pkg.name);
    this.checkNames(name, nicknames, pkg);
    this.unregister(pkg);
    pkg.rename(name, nicknames);
    return this.register(pkg);
  }
  deletePackage(pkg: LispPackage) {
    if (!this.registered(pkg)) return false;
    this.unregister(pkg);
    pkg.unlink();
    return true;
  }
  packages() { return this.view; }
  package(name: string) { return this.aliases.get(name) ?? this.view.get(name); }
  makePackage(name: string, ...nicknames: string[]): LispPackage {
    this.checkNames(name, nicknames);
    return this.register(new LispPackage(this, name, nicknames, (n, k) => this.fresh(n, k)));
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
    if (!symbol) {
      if (this.heap.kind(word) !== 'symbol') typeFault(this, word, 'SYMBOL', 'expected a symbol');
      throw Error('unknown symbol ' + word);
    }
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
  /** @internal Save an identity graph, including detached packages with live handles. */
  saveNames(ref: Ref, include = (_: Word) => true) {
    const handles = new Map([...this.handles].filter(([, word]) => include(word)));
    const all = [...new Set([...this.canonical.values(), ...handles.keys()])];
    const ids = new Map(all.map((p, i) => [p, i]));
    const packages = all.map(p => p.save(ids, handles.get(p)));
    const symbols = new Map<Word, SymbolState>();
    for (const [word, symbol] of this.symbols.records)
      if (include(word)) symbols.set(word, symbol.save(symbol.home && ids.get(symbol.home)));
    return namespace.write({ packages, symbols }, ref);
  }

  /** @internal Restore into a fresh kernel. Captured host package identities
   * remain valid, as do any primitive names that were reused at reservation. */
  restoreNames(data: unknown, read: Read) {
    const { packages, symbols } = namespace.read(data, read);
    const initial = new Map(this.canonical);
    for (const pkg of initial.values()) this.deletePackage(pkg);
    this.handles.clear();
    this.packageObjects.clear();
    const pkgs = packages.map(state => {
      const old = state.registered && initial.get(state.name);
      const pkg = old || new LispPackage(this, state.name, state.aliases, (n, k) => this.fresh(n, k));
      pkg.rename(state.name, state.aliases);
      if (state.registered) {
        this.checkNames(pkg.name, pkg.nicknames);
        this.register(pkg);
      }
      pkg.restore(state);
      if (state.handle !== undefined) this.packageHandle(pkg, state.handle);
      return pkg;
    });
    const at = (i: number) => {
      if (!pkgs[i]) throw Error('unknown package in image');
      return pkgs[i];
    };
    for (const [word, state] of symbols) {
      const symbol = this.symbol(word);
      const home = state.home === undefined ? undefined : at(state.home);
      if (home && home.find(symbol.name) !== word) throw Error('invalid symbol home in image');
      symbol.restore(state, home);
    }
    for (const [i, state] of packages.entries()) if (state.uses.length) pkgs[i].useAll(state.uses.map(at));
    if (!this.registered(this.standard) || !this.registered(this.keywords) ||
        this.cl('NIL') !== this.nil || this.cl('T') !== this.t)
      throw Error('image lacks required standard packages');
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

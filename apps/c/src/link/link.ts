// link.ts — several translation units as one program. Each unit is preprocessed, parsed and analyzed on its own (so
// `static` names, tags and typedefs stay per unit); then the symbols with external linkage are unified by name, and
// codegen generates the whole program at once, looking every symbol up through `canon`.
//
// The rules are a static linker's:
//   - one canonical symbol per external name: a copy of its definition (or of its first declaration, when nothing
//     defines it), with the attributes of all its declarations merged;
//   - two definitions of a function, or two initialized definitions of a variable, are an error, except that a
//     definition in a user unit overrides one in a library unit (an archive member is only pulled in when needed), and
//     a strong definition overrides a weak one (`__attribute__((weak))`; of two weak ones the first is kept);
//   - an alias (`__attribute__((alias("t")))`, musl's weak_alias) that wins is its target: every reference to its name
//     is a reference to the target's symbol;
//   - the constructors (`__attribute__((constructor(N)))`) of the definitions that won, by priority and then in link
//     order, are what the start-up code's __wasm_call_ctors calls;
//   - tentative definitions (`int x;`) merge with each other and with one initialized definition (as -fcommon);
//   - a function and a variable of the same name, or two declarations with different wasm signatures, are errors
//     (`main` excepted: _start calls it with (argc, argv) whatever it takes, see codegen's `call`; likewise
//     `__main_argc_argv`, wasi-libc's name of a `main` with parameters), unless one is the program's and the other
//     the library's: then they are two symbols, the library's used by the library only;
//   - with wasi-libc (LinkOptions.wasiMain), the program's `main` is linked as `__main_void` or `__main_argc_argv`.
//
// The units themselves are never modified: the canonical symbols are fresh objects, so a library's analyzed units can
// be cached and linked into many programs.

import { fail, where } from '../diag.ts';
import { ptr, sizeOf, typeStr, wasmType } from '../sema/types.ts';
import type { CType } from '../sema/types.ts';
import type { Sym, TExpr, TFunc, TStmt, TUnit } from '../sema/tast.ts';

export interface LinkInput {
  unit: TUnit;
  /** a library unit: its definitions give way to a user unit's */
  lib: boolean;
}

export interface LinkOptions {
  /**
   * the program's `main` is linked by the name clang gives it on wasm, which wasi-libc's start file calls:
   * `__main_void` when it takes no parameters, else `__main_argc_argv` (wasi-libc's weak `__main_void` gets the
   * arguments and calls it)
   */
  wasiMain?: boolean;
}

/** the name a program's `main` is linked by under WASI (LinkOptions.wasiMain) */
export function wasiMainName(main: Sym): string {
  const t = main.type as CType & { k: 'func' };
  return t.params.length ? '__main_argc_argv' : '__main_void';
}

/** a whole program: what codegen needs, and the map from each unit's symbols to the canonical ones */
export interface Program {
  /** canonical symbols of the globals (external ones once, internal and local-static ones as they are) */
  globals: Sym[];
  /** canonical function symbols, each once */
  funcSyms: Sym[];
  /** the function definitions that won (a library's definition overridden by a user's is left out) */
  funcs: TFunc[];
  strings: TUnit['strings'];
  warnings: string[];
  canon: (s: Sym) => Sym;
  /** the constructors to run before main, in order (canonical symbols) */
  ctors: Sym[];
}

/** the wasm signature of a function type, as text (to compare declarations across units) */
function sigText(t: CType): string | null {
  if (t.k !== 'func' || !t.proto) return null;
  const w = (x: CType) => wasmType(x) ?? 'i32';
  const ps = [...(t.ret.k === 'struct' ? ['i32'] : []), ...t.params.map(w), ...(t.variadic ? ['i32'] : [])];
  return `(${ps.join(',')})->${t.ret.k === 'void' || t.ret.k === 'struct' ? '' : w(t.ret)}`;
}

interface Group {
  name: string;
  decls: { s: Sym; lib: boolean }[];
}

export function link(inputs: LinkInput[], opts: LinkOptions = {}): Program {
  const groups = new Map<string, Group>();
  const add = (s: Sym, lib: boolean) => {
    if (s.linkage !== 'external') return;
    const name = opts.wasiMain && !lib && s.kind === 'func' && s.name === 'main' ? wasiMainName(s) : s.name;
    let g = groups.get(name);
    if (!g) groups.set(name, (g = { name, decls: [] }));
    if (!g.decls.some(d => d.s === s)) g.decls.push({ s, lib });
  };
  for (const { unit, lib } of inputs) {
    for (const s of unit.funcSyms) add(s, lib);
    for (const s of unit.globals) add(s, lib);
  }
  // A program's variable named like a library function (Embench's statemate: `unsigned long time;`), or a program's
  // function named like a library variable: the two are different symbols, as with a static library, whose member
  // defining the name is linked only for the library's own references. Within the program, or within the library, a
  // function and a variable of one name stay an error.
  const isFunc = (d: Group['decls'][number]) => d.s.kind === 'func';
  for (const g of [...groups.values()]) {
    const user = g.decls.filter(d => !d.lib),
      lib = g.decls.filter(d => d.lib);
    if (!user.length || !lib.length || isFunc(user[0]) === isFunc(lib[0])) continue;
    if (user.some(d => isFunc(d) !== isFunc(user[0])) || lib.some(d => isFunc(d) !== isFunc(lib[0]))) continue;
    g.decls = user;
    groups.set(`${g.name}\0lib`, { name: g.name, decls: lib });
  }
  const map = new Map<Sym, Sym>();
  const aliases: { decls: Sym[]; target: Sym }[] = [];
  /** the definition of each external name that won, by original symbol */
  const winners = new Set<Sym>();
  for (const g of groups.values()) {
    const kinds = new Set(g.decls.map(d => d.s.kind));
    if (kinds.size > 1) {
      const [a, b] = [g.decls.find(d => d.s.kind === 'func')!, g.decls.find(d => d.s.kind !== 'func')!];
      fail(b.s.pos, `'${g.name}' redeclared as a different kind of symbol (a function at ${where(a.s.pos)})`);
    }
    const isFunc = g.decls[0].s.kind === 'func';
    let def: { s: Sym; lib: boolean } | null = null;
    /** whether d replaces the definition chosen so far, or loses to it; two that neither replaces are an error */
    const better = (d: { s: Sym; lib: boolean }): boolean | null => {
      if (!def) return true;
      if (def.lib !== d.lib) return def.lib;
      if (def.s.attrs.weak !== d.s.attrs.weak) return def.s.attrs.weak;
      if (def.s.attrs.weak) return false;
      return null;
    };
    const choose = (d: { s: Sym; lib: boolean }) => {
      const b = better(d);
      if (b === null) fail(d.s.pos, `duplicate definition of '${g.name}' (first defined at ${where(def!.s.pos)})`);
      if (b) def = d;
    };
    if (isFunc) {
      for (const d of g.decls) if (d.s.defined) choose(d);
    } else {
      // initialized definitions (and aliases) first; tentative ones (defined, no initializer) merge, the largest wins
      for (const d of g.decls) if (d.s.defined && (d.s.init || d.s.attrs.alias)) choose(d);
      if (!def || (def as { lib: boolean }).lib || (def as { s: Sym }).s.attrs.weak) {
        const tent = g.decls.filter(d => d.s.defined && !d.s.init && !d.s.attrs.alias && (!def || better(d)));
        if (tent.length) def = tent.reduce((a, b) => (sizeOf(b.s.type) > sizeOf(a.s.type) ? b : a));
      }
    }
    const base = def ?? g.decls[0];
    if (def) winners.add(def.s);
    const c: Sym = { ...base.s, attrs: { ...base.s.attrs } };
    for (const d of g.decls) {
      for (const k of ['exportName', 'importModule', 'importName', 'visibility'] as const) if (c.attrs[k] === null) c.attrs[k] = d.s.attrs[k];
      if (c.attrs.ctor === null) c.attrs.ctor = d.s.attrs.ctor;
    }
    // a weak reference stays weak only when every declaration says so
    if (!def) c.attrs.weak = g.decls.every(d => d.s.attrs.weak);
    if (isFunc && g.name !== 'main' && g.name !== '__main_argc_argv') {
      const want = sigText(c.type);
      for (const d of g.decls) {
        // a program's own definition of a library name replaces the library's, whose declarations then do not
        // count (an archive member that is not pulled in; gcc torture 20090711-1 defines `long long div(long long)`)
        if (def && !def.lib && d.lib) continue;
        const got = sigText(d.s.type);
        if (want && got && got !== want)
          fail(d.s.pos, `conflicting types for '${g.name}': '${typeStr(d.s.type)}' here, '${typeStr(c.type)}' at ${where(c.pos)}`);
      }
    }
    for (const d of g.decls) map.set(d.s, c);
    if (def && (def as { s: Sym }).s.aliasOf) aliases.push({ decls: g.decls.map(d => d.s), target: (def as { s: Sym }).s.aliasOf! });
  }
  // an alias that won is its target (resolved after every group, since the target may be another group's)
  const canon0 = (s: Sym): Sym => map.get(s) ?? s;
  for (const a of aliases) {
    let t = canon0(a.target);
    for (let n = 0; n < 100 && map.get(t) && map.get(t) !== t; n++) t = canon0(t);
    for (const s of a.decls) map.set(s, t);
  }
  for (const [k, v] of map) {
    // a chain: an alias whose target's name is itself an alias that won
    let t = v;
    for (let n = 0; n < 100 && map.has(t) && map.get(t) !== t; n++) t = map.get(t)!;
    if (t !== v) map.set(k, t);
  }
  const canon = (s: Sym): Sym => map.get(s) ?? s;

  const globals: Sym[] = [];
  const funcSyms: Sym[] = [];
  const funcs: TFunc[] = [];
  const seen = new Set<Sym>();
  const once = (s: Sym, into: Sym[]) => {
    const c = canon(s);
    if (!seen.has(c)) {
      seen.add(c);
      into.push(c);
    }
  };
  const strings: TUnit['strings'] = [];
  const warnings: string[] = [];
  const ctors: { s: Sym; prio: number; order: number }[] = [];
  for (const { unit } of inputs) {
    for (const s of unit.globals) once(s, globals);
    for (const s of unit.funcSyms) once(s, funcSyms);
    for (const f of unit.funcs)
      if (f.sym.linkage !== 'external' || winners.has(f.sym)) {
        funcs.push(f);
        if (f.sym.attrs.ctor !== null) ctors.push({ s: canon(f.sym), prio: f.sym.attrs.ctor, order: ctors.length });
      }
    strings.push(...unit.strings);
    warnings.push(...unit.warnings);
  }
  ctors.sort((a, b) => a.prio - b.prio || a.order - b.order);
  // __wasm_call_ctors, which the start-up code calls and wasm-ld synthesizes: the constructors in order
  const cc = groups.get('__wasm_call_ctors');
  if (cc && cc.decls[0].s.kind === 'func' && !cc.decls.some(d => d.s.defined)) {
    const s = canon(cc.decls[0].s);
    s.defined = true;
    funcs.push(callsInOrder(s, ctors.map(c => c.s)));
  }
  return { globals, funcSyms, funcs, strings, warnings, canon, ctors: ctors.map(c => c.s) };
}

/** a function without parameters whose body calls each of `callees` (functions without parameters) in turn */
function callsInOrder(s: Sym, callees: Sym[]): TFunc {
  const pos = s.pos;
  const items: TStmt[] = callees.map(f => {
    const ft = f.type as CType & { k: 'func' };
    const fn: TExpr = { k: 'decay', e: { k: 'var', sym: f, type: f.type, pos }, type: ptr(f.type), pos };
    return { k: 'expr', e: { k: 'call', f: fn, args: [], ft, sym: f, type: ft.ret, pos }, pos };
  });
  return { sym: s, params: [], body: { k: 'block', items, pos }, locals: [], needsCfg: false };
}

/** one unit as a program (no other unit to link with) */
export function single(unit: TUnit): Program {
  return link([{ unit, lib: false }]);
}

/** a Map from symbols that looks every key up by its canonical symbol (Program.canon) */
export class SymMap<V> extends Map<Sym, V> {
  declare c: (s: Sym) => Sym;
  constructor(c: (s: Sym) => Sym) {
    super();
    this.c = c;
  }
  get(k: Sym): V | undefined {
    return super.get(this.c(k));
  }
  set(k: Sym, v: V): this {
    return super.set(this.c(k), v);
  }
  has(k: Sym): boolean {
    return super.has(this.c(k));
  }
}
/** a Set of symbols that looks every key up by its canonical symbol */
export class SymSet extends Set<Sym> {
  declare c: (s: Sym) => Sym;
  constructor(c: (s: Sym) => Sym) {
    super();
    this.c = c;
  }
  add(k: Sym): this {
    return super.add(this.c(k));
  }
  has(k: Sym): boolean {
    return super.has(this.c(k));
  }
}

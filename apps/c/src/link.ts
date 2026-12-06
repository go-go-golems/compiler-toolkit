// link.ts — several translation units as one program. Each unit is preprocessed, parsed and analyzed on its own (so
// `static` names, tags and typedefs stay per unit); then the symbols with external linkage are unified by name, and
// codegen generates the whole program at once, looking every symbol up through `canon`.
//
// The rules are a static linker's:
//   - one canonical symbol per external name: a copy of its definition (or of its first declaration, when nothing
//     defines it), with the attributes of all its declarations merged;
//   - two definitions of a function, or two initialized definitions of a variable, are an error, except that a
//     definition in a user unit overrides one in a library unit (an archive member is only pulled in when needed);
//   - tentative definitions (`int x;`) merge with each other and with one initialized definition (as -fcommon);
//   - a function and a variable of the same name, or two declarations with different wasm signatures, are errors
//     (`main` excepted: _start calls it with (argc, argv) whatever it takes, see codegen's `call`), unless one is the
//     program's and the other the library's: then they are two symbols, the library's used by the library only.
//
// The units themselves are never modified: the canonical symbols are fresh objects, so a library's analyzed units can
// be cached and linked into many programs.

import { fail, where } from './diag.ts';
import { sizeOf, typeStr, wasmType } from './types.ts';
import type { CType } from './types.ts';
import type { Sym, TFunc, TUnit } from './tast.ts';

export interface LinkInput {
  unit: TUnit;
  /** a library unit: its definitions give way to a user unit's */
  lib: boolean;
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

export function link(inputs: LinkInput[]): Program {
  const groups = new Map<string, Group>();
  const add = (s: Sym, lib: boolean) => {
    if (s.linkage !== 'external') return;
    let g = groups.get(s.name);
    if (!g) groups.set(s.name, (g = { name: s.name, decls: [] }));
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
    if (isFunc) {
      for (const d of g.decls) {
        if (!d.s.defined) continue;
        if (!def) def = d;
        else if (def.lib && !d.lib) def = d;
        else if (!(d.lib && !def.lib)) fail(d.s.pos, `duplicate definition of '${g.name}' (first defined at ${where(def.s.pos)})`);
      }
    } else {
      // initialized definitions first; tentative ones (defined, no initializer) merge, the largest wins
      for (const d of g.decls) {
        if (!d.s.defined || !d.s.init) continue;
        if (!def) def = d;
        else if (def.lib && !d.lib) def = d;
        else if (!(d.lib && !def.lib)) fail(d.s.pos, `duplicate definition of '${g.name}' (first defined at ${where(def.s.pos)})`);
      }
      if (!def || def.lib) {
        const tent = g.decls.filter(d => d.s.defined && !d.s.init && (!def || !d.lib));
        if (tent.length) def = tent.reduce((a, b) => (sizeOf(b.s.type) > sizeOf(a.s.type) ? b : a));
      }
    }
    const base = def ?? g.decls[0];
    if (def) winners.add(def.s);
    const c: Sym = { ...base.s, attrs: { ...base.s.attrs } };
    for (const d of g.decls)
      for (const k of ['exportName', 'importModule', 'importName', 'visibility'] as const) if (c.attrs[k] === null) c.attrs[k] = d.s.attrs[k];
    if (isFunc && g.name !== 'main') {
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
  for (const { unit } of inputs) {
    for (const s of unit.globals) once(s, globals);
    for (const s of unit.funcSyms) once(s, funcSyms);
    for (const f of unit.funcs) if (f.sym.linkage !== 'external' || winners.has(f.sym)) funcs.push(f);
    strings.push(...unit.strings);
    warnings.push(...unit.warnings);
  }
  return { globals, funcSyms, funcs, strings, warnings, canon };
}

/** one unit as a program (no other unit to link with) */
export function single(unit: TUnit): Program {
  return link([{ unit, lib: false }]);
}

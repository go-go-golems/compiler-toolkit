import type { MacroRuntime } from './expand.ts';
import { fault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import type { Syntax } from './syntax.ts';
import type { LispPackage, ResolveConflict, World } from './world.ts';
import { isString, text } from './array-text.ts';
import { integerValue } from './bounds.ts';
import { list, unpack } from './list.ts';

/** Name conversion is also used during expansion. Keep case exact even
 * when the package was designated with an escaped symbol. */
export function spelling(w: World, x: Word): string {
  const h = w.heap;
  if (h.kind(x) === 'symbol') return w.symbol(x).name;
  if (h.kind(x) === 'character') return h.characterValue(x);
  if (isString(h, x)) return text(h, x);
  typeFault(w, x, list(h, [w.cl('OR'), w.cl('SYMBOL'), w.cl('CHARACTER'), w.cl('STRING')]), 'expected a string designator');
}

function phased(s: Syntax, body: Word) {
  return s.call('EVAL-WHEN', s.list(...['COMPILE-TOPLEVEL', 'LOAD-TOPLEVEL', 'EXECUTE'].map(k => s.world.keyword(k))), body);
}

// A unit must be loadable before any references into the new package can
// be resolved. Store strings instead of the designators from the input.
function definition(s: Syntax, [name, ...options]: Word[]) {
  if (name === undefined) fault('DEFPACKAGE requires a name');
  const w = s.world, h = w.heap;
  const normalized = (x: Word) => s.keep(h.string(spelling(w, x)));
  const groups = new Map<string, Word[]>(), names = new Map<string, string>();
  for (const option of options) {
    const [key, ...values] = s.items(option);
    const op = ['NICKNAMES', 'USE', 'SHADOW', 'SHADOWING-IMPORT-FROM', 'IMPORT-FROM',
      'INTERN', 'EXPORT', 'SIZE', 'DOCUMENTATION'].find(k => key === w.keyword(k));
    if (!op) fault('unknown DEFPACKAGE option');
    const items = groups.get(op) ?? [];
    if (op === 'SIZE' || op === 'DOCUMENTATION') {
      if (items.length || values.length !== 1) fault('expected one :' + op + ' value');
      if (op === 'SIZE' && integerValue(w, values[0]) < 0n) fault('negative package size');
      if (op === 'DOCUMENTATION' && !isString(h, values[0])) typeFault(w, values[0], 'STRING', 'expected documentation string');
      items.push(values[0]);
    } else {
      const from = op === 'IMPORT-FROM' || op === 'SHADOWING-IMPORT-FROM';
      if (from && !values.length) fault('expected a source package for :' + op);
      const args = values.map((x, i) => {
        const source = (from && i === 0) || op === 'USE';
        const pkg = source && w.packageObject(x);
        const literal = pkg ? s.keep(h.string(pkg.name)) : normalized(x);
        if (!source && op !== 'NICKNAMES') {
          const n = text(h, literal), previous = names.get(n);
          if (previous && (op === 'INTERN' || previous === 'INTERN' ||
            (op !== 'EXPORT' && previous !== 'EXPORT'))) fault('conflicting DEFPACKAGE options for ' + n);
          if (op !== 'EXPORT' || !previous) names.set(n, op);
        }
        return literal;
      });
      if (from) items.push(s.list(...args));
      else items.push(...args);
    }
    groups.set(op, items);
  }
  const args = Array.from(groups, ([key, values]) => s.quote(s.list(w.keyword(key), ...values)));
  return phased(s, s.internal('DEFINE-PACKAGE', normalized(name), ...args));
}

type PackageOperations = {
  required: (designator: Word) => LispPackage;
  mutable: (pkg: LispPackage) => LispPackage;
  problem: (designator: Word, correction: string) => void;
  conflict: (importing: boolean) => ResolveConflict;
};

/** Both interactive evaluation and file loading execute these phases in
 * the specified order, regardless of the order of options in the source. */
export function definePackage(w: World, [name, ...options]: Word[], ops: PackageOperations): Word {
  const h = w.heap, key = text(h, name);
  const groups = new Map(options.map(option => {
    const [k, ...items] = unpack(w, option);
    return [w.symbol(k).name, items] as const;
  }));
  const names = (op: string) => (groups.get(op) ?? []).map(x => text(h, x));
  const uses = groups.get('USE')?.map(ops.required) ?? [w.package('CL')];
  const imported = (op: string) => (groups.get(op) ?? []).flatMap(row => {
    const [from, ...items] = unpack(w, row), source = ops.required(from);
    return items.map(x => {
      const n = text(h, x);
      const found = source.find(n);
      if (found !== undefined) return found;
      ops.problem(w.packageWord(source), 'Intern ' + n.replace(/~/g, '~~') + ' in the source package.');
      return ops.mutable(source).intern(n);
    });
  });
  const shadows = imported('SHADOWING-IMPORT-FROM'), imports = imported('IMPORT-FROM');
  const old = w.findPackage(key), aliases = names('NICKNAMES');
  const p = old ? ops.mutable(old) : w.makePackage(key, ...aliases);
  try {
    if (old && groups.has('NICKNAMES')) w.renamePackage(p, p.name, ...aliases);
    for (const n of names('SHADOW')) p.shadow(n);
    for (const word of shadows) p.shadowingImport(word);
    p.useAll(uses, ops.conflict(false));
    p.importAll(imports, ops.conflict(true));
    for (const n of names('INTERN')) p.intern(n);
    p.exportAll(names('EXPORT').map(n => p.intern(n)), ops.conflict(false));
    if (groups.has('DOCUMENTATION')) p.documentation = names('DOCUMENTATION')[0];
    return w.packageWord(p);
  } catch (error) {
    if (!old) w.deletePackage(p);
    throw error;
  }
}

export function installPackageMacros(macros: MacroRuntime) {
  const w = macros.world;
  macros.macro('DEFPACKAGE', definition);
  macros.macro('IN-PACKAGE', (s, args) => {
    if (args.length !== 1) fault('IN-PACKAGE requires one literal name');
    const name = s.keep(w.heap.string(spelling(w, args[0])));
    return phased(s, s.call('SETQ', w.cl('*PACKAGE*'), s.internal('REQUIRE-PACKAGE', name)));
  });
  for (const op of ['DO-SYMBOLS', 'DO-EXTERNAL-SYMBOLS', 'DO-ALL-SYMBOLS']) {
    macros.macro(op, (s, [spec, ...body]) => {
      const all = op === 'DO-ALL-SYMBOLS';
      const [variable, ...args] = s.items(spec);
      if (variable === undefined || args.length > (all ? 1 : 2)) fault('invalid ' + op + ' binding');
      const source = all ? s.call('LIST-ALL-PACKAGES') : s.call('LIST', args[0] ?? w.cl('*PACKAGE*'));
      const items = s.internal('PACKAGE-SYMBOLS', source, s.quote(w.cl(op)));
      return s.call('DOLIST', s.list(variable, items, args[all ? 0 : 1] ?? w.nil), ...body);
    });
  }
  macros.macro('WITH-PACKAGE-ITERATOR', (s, [spec, ...body]) => {
    const [name, packages, ...kinds] = s.items(spec);
    if (!kinds.length || kinds.some(k => !['INTERNAL', 'EXTERNAL', 'INHERITED'].some(x => k === w.keyword(x))))
      fault('expected package iterator symbol types');
    return s.iterator(name, s.internal('PACKAGE-ITERATOR', packages, ...kinds), 'NEXT-PACKAGE-SYMBOL', body);
  });
}

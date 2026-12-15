import { isString, text } from './array-text.ts';
import { fault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import { functionName } from './syntax.ts';
import { parseKeywords } from './keywords.ts';
import { list, unpack } from './list.ts';
import type { Machine } from './machine.ts';
import { definePackage, spelling } from './package-macros.ts';
import type { Registration } from './primitives.ts';
import type { LispPackage, World } from './world.ts';

export { installPackageMacros } from './package-macros.ts';

/** All lookups use the world's package graph. A machine contributes dynamic
 * binding lookup and continuable conditions, never a second namespace. */
export function installPackages(w: World, machine: Machine | undefined, r: Registration) {
  const { heap: h, nil, t } = w, { one, define, test } = r;
  if (machine) w.installCurrentPackage();
  const current = () => w.currentPackage(machine && (name => machine.value(name)));
  const word = (p: LispPackage) => w.packageWord(p);
  const string = (x: Word) => {
    if (!isString(h, x)) typeFault(w, x, 'STRING', 'expected a string');
    return text(h, x);
  };
  const many = (x: Word) => x === nil || h.kind(x) === 'pair' ? unpack(w, x) : [x];
  const find = (x: Word) => w.packageObject(x) ?? w.findPackage(spelling(w, x));
  const required = (x: Word) => {
    const p = find(x);
    if (!p || !w.registered(p)) fault('unknown package', 'PACKAGE-ERROR', { PACKAGE: x });
    return p;
  };
  const target = (x?: Word) => x === undefined ? current() : required(x);
  const mutable = (p: LispPackage) => {
    if (p === w.package('CL') || p === w.package('KEYWORD') || p === w.package('CTK'))
      fault('reserved package ' + p.name, 'PACKAGE-ERROR', { PACKAGE: word(p) });
    return p;
  };
  const problem = (x: Word, correction: string) => {
    if (!machine) fault(correction, 'PACKAGE-ERROR', { PACKAGE: x });
    machine.call(w.cl('CERROR'), [h.string(correction), w.cl('PACKAGE-ERROR'), w.keyword('PACKAGE'), x]);
  };
  const describe = (x: Word) => {
    const s = w.symbol(x);
    return ((s.home?.name ?? '#') + '::' + s.name).replace(/~/g, '~~');
  };
  const conflict = (importing: boolean) => (p: LispPackage, existing: Word, incoming: Word) => {
    const keep = importing ? incoming : existing, hide = importing ? existing : incoming;
    problem(word(p), 'Keep ' + describe(keep) + ' as a shadowing symbol instead of ' + describe(hide) + '.');
  };

  test('PACKAGEP', 1, ([x]) => w.packageObject(x) !== undefined);
  one('FIND-PACKAGE', 1, ([x]) => {
    const p = find(x);
    return p ? word(p) : nil;
  });
  if (machine) one('CTK:REQUIRE-PACKAGE', 1, ([x]) => word(required(x)));
  one('PACKAGE-NAME', 1, ([x]) => {
    const p = w.packageObject(x) ?? required(x);
    return w.registered(p) ? h.string(p.name) : nil;
  });
  one('PACKAGE-NICKNAMES', 1, ([x]) => h.scope(keep =>
    list(h, required(x).nicknames.map(n => keep(h.string(n))))));
  one('PACKAGE-USE-LIST', 1, ([x]) => list(h, required(x).used().map(word)));
  one('PACKAGE-USED-BY-LIST', 1, ([x]) => list(h, required(x).usedBy().map(word)));
  one('PACKAGE-SHADOWING-SYMBOLS', 1, ([x]) => list(h, required(x).shadowingSymbols()));
  one('LIST-ALL-PACKAGES', 0, () => list(h, w.packages().map(word)));
  if (machine) one('CTK:DEFINE-PACKAGE', [1], args => definePackage(w, args, { required, mutable, problem, conflict }));
  const nick = w.keyword('NICKNAMES'), use = w.keyword('USE');
  one('MAKE-PACKAGE', [1], args => {
    const opts = parseKeywords(w, args, 1, [nick, use]);
    const aliases = unpack(w, opts.get(nick) ?? nil).map(x => spelling(w, x));
    const uses = opts.has(use) ? unpack(w, opts.get(use)!).map(required) : [w.package('CL')];
    const name = spelling(w, args[0]), existing = w.findPackage(name);
    if (existing) {
      problem(word(existing), 'Return the existing package.');
      return word(existing);
    }
    const free = aliases.filter(alias => {
      const owner = w.findPackage(alias);
      if (!owner) return true;
      problem(word(owner), 'Omit the nickname ' + alias.replace(/~/g, '~~') + '.');
      return false;
    });
    const p = w.makePackage(name, ...free);
    try { return word(p.useAll(uses, conflict(false))); }
    catch (error) { w.deletePackage(p); throw error; }
  });
  one('RENAME-PACKAGE', [2, 3], ([x, name, nick = nil]) =>
    word(w.renamePackage(mutable(required(x)), spelling(w, name), ...unpack(w, nick).map(n => spelling(w, n)))));
  test('DELETE-PACKAGE', 1, ([x]) => {
    const p = find(x);
    if (!p) { problem(x, 'Return NIL for the missing package.'); return false; }
    if (!w.registered(p)) return false;
    mutable(p);
    if (p.usedBy().length) problem(word(p), 'Remove all uses before deleting the package.');
    return w.deletePackage(p);
  });

  for (const op of ['INTERN', 'FIND-SYMBOL']) define(op, [1, 2], ([x, pkg]) => {
    const name = string(x), p = target(pkg), status = p.status(name);
    if (status) return [p.find(name)!, w.keyword(status.toUpperCase())];
    return [op === 'INTERN' ? p.intern(name) : nil, nil];
  });
  one('FIND-ALL-SYMBOLS', 1, ([x]) => {
    const name = spelling(w, x), found = new Set<Word>();
    for (const p of w.packages()) {
      const value = p.find(name);
      if (value !== undefined) found.add(value);
    }
    return list(h, [...found]);
  });
  test('UNINTERN', [1, 2], ([x, pkg]) => mutable(target(pkg)).unintern(x));
  for (const op of ['USE-PACKAGE', 'UNUSE-PACKAGE', 'SHADOW', 'SHADOWING-IMPORT', 'IMPORT', 'EXPORT', 'UNEXPORT']) {
    one(op, [1, 2], ([input, pkg]) => {
      const p = mutable(target(pkg)), args = many(input);
      switch (op) {
        case 'USE-PACKAGE': p.useAll(args.map(required), conflict(false)); break;
        case 'UNUSE-PACKAGE': for (const other of args.map(required)) p.unuse(other); break;
        case 'SHADOW': for (const name of args.map(x => spelling(w, x))) p.shadow(name); break;
        case 'SHADOWING-IMPORT':
          for (const symbol of args.map(x => w.symbol(x))) p.shadowingImport(symbol.word);
          break;
        case 'IMPORT': p.importAll(args, conflict(true)); break;
        case 'EXPORT':
          for (const s of args.map(x => w.symbol(x))) if (p.find(s.name) !== s.word)
            problem(word(p), 'Import the inaccessible symbol ' + describe(s.word) + ' before export.');
          p.importAll(args.filter(x => p.find(w.symbol(x).name) !== x), conflict(true));
          p.exportAll(args, conflict(false));
          break;
        case 'UNEXPORT': p.unexportAll(args); break;
      }
      return t;
    });
  }

  if (machine) {
    const external = w.cl('DO-EXTERNAL-SYMBOLS'), all = w.cl('DO-ALL-SYMBOLS');
    const statuses = { internal: w.keyword('INTERNAL'), external: w.keyword('EXTERNAL'), inherited: w.keyword('INHERITED') };
    // Snapshot identities as traced words. Mutation during a callback may
    // remove the very last package entry holding the current symbol.
    one('CTK:PACKAGE-SYMBOLS', 2, ([packages, mode]) => {
      const items: Word[] = [];
      for (const p of unpack(w, packages).map(required)) for (const [symbol, status] of p.accessible()) {
        if (mode === external && status !== 'external') continue;
        if (mode === all && status === 'inherited') continue;
        items.push(symbol);
      }
      return list(h, items);
    });
    one('CTK:PACKAGE-ITERATOR', [2], ([packages, ...kinds]) => {
      const data = [0n];
      for (const p of many(packages).map(required)) {
        const owner = word(p);
        for (const [symbol, status] of p.accessible()) {
          const key = statuses[status];
          if (kinds.includes(key)) data.push(symbol, key, owner);
        }
      }
      return h.allocate('vector', data);
    });
    define('CTK:NEXT-PACKAGE-SYMBOL', 1, ([state]) => {
      const i = Number(h.integerValue(h.get(state, 0))) + 1;
      if (i >= h.length(state)) return [nil];
      h.set(state, 0, h.integer(BigInt(i + 2)));
      return [t, h.get(state, i), h.get(state, i + 1), h.get(state, i + 2)];
    });
  }

  one('MAKE-SYMBOL', 1, ([x]) => w.uninterned(string(x)));
  one('SYMBOL-NAME', 1, ([x]) => h.string(w.symbol(x).name));
  one('SYMBOL-PACKAGE', 1, ([x]) => {
    const home = w.symbol(x).home;
    return home ? word(home) : nil;
  });
  one('COPY-SYMBOL', [1, 2], ([x, properties = nil]) => h.scope(keep => {
    const source = w.symbol(x), id = keep(w.uninterned(source.name));
    if (properties !== nil) {
      const copy = w.symbol(id);
      if (machine ? machine.bound(x) : source.value.bound) copy.value.set(machine ? machine.value(x) : source.value.get());
      if (source.function.bound) copy.function.set(source.function.get());
      if (source.macro.bound) copy.macro.set(source.macro.get());
      if (source.plist.bound) copy.plist.set(list(h, unpack(w, source.plist.get())));
    }
    return id;
  }));
  let serial = 0n;
  one('GENTEMP', [0, 2], ([prefix, pkg]) => {
    const stem = prefix === undefined ? 'T' : string(prefix), p = target(pkg);
    let name;
    do name = stem + ++serial; while (p.find(name) !== undefined);
    return p.intern(name);
  });

  function documentation(x: Word, kind: Word, value?: Word) {
    const p = w.packageObject(x);
    if (p) {
      if (value !== undefined) p.documentation = value === nil ? undefined : string(value);
      return p.documentation === undefined ? nil : h.string(p.documentation);
    }
    const role = w.symbol(kind).name;
    const sym = h.kind(x) === 'closure' ? undefined : w.symbol(functionName(w, x));
    const binding = role === 'FUNCTION' ? (sym?.macro.bound ? sym.macro : sym?.function)
      : role === 'COMPILER-MACRO' ? sym?.compilerMacro : role === 'SETF' ? sym?.setfExpander : undefined;
    const fn = !sym ? x : binding?.bound ? binding.get() : undefined;
    if (machine && fn !== undefined) {
      const doc = machine.documentation(fn, value === nil ? null : value === undefined ? undefined : string(value));
      return doc == null ? nil : h.string(doc);
    }
    if (!sym) return nil;
    const cell = sym.documentation(role);
    if (value !== undefined) {
      if (value === nil) cell.clear();
      else { string(value); cell.set(value); }
    }
    return cell.bound ? cell.get() : nil;
  }
  one('DOCUMENTATION', 2, ([x, kind]) => documentation(x, kind));
  one('SETF:DOCUMENTATION', 3, ([value, x, kind]) => { documentation(x, kind, value); return value; });
}

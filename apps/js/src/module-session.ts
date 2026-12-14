// A session owns all mutable bindings, namespaces and evaluation state.
import { HostRuntime, type HostModule } from './runtime.ts';
import { translate } from './translate.ts';
import { verifyFunction } from './verify.ts';

import { canonical } from './module-package.ts';
import type { ModulePackage } from './module-package.ts';

type Cell = () => unknown;
type Namespace = Readonly<Record<string, any>>;
interface Instance {
  namespace: Namespace;
  cells: Map<string, Cell>;
  own: Cell;
  dependencies: Instance[];
  body?: Generator;
  state: 'ready' | 'running' | 'done' | 'failed';
  error?: unknown;
}

/** Verify bytecode and linkage once. Keep the plan private to the trusted host.
 * Its file records contain declarations only, never cells or evaluation state. */
export function prepareModules({ files, program, entry }: ModulePackage) {
  if (!files.has(entry) || !program.strict) throw Error('Invalid module entry');
  const ids = new Set<string>();
  for (const [address, fn] of program.functions) {
    if (!fn.file || !files.has(fn.file) || canonical(fn.file) !== fn.file || address !== fn.address ||
        !address.startsWith(fn.file + ':') || !fn.id.startsWith(fn.file + ':') ||
        fn.moduleSlots !== files.get(fn.file)!.imports.size + 1) throw Error('Invalid module identity ' + address);
    if (ids.has(fn.id)) throw Error('Duplicate module function ' + fn.id);
    ids.add(fn.id);
    const problems = verifyFunction(fn);
    if (problems.length) throw Error(problems[0]);
    for (const c of fn.constants) if (c.kind === 'function' && program.functions.get(c.address)?.file !== fn.file) throw Error('Invalid function reference ' + c.address);
  }
  const roots = new Map<string, string>();
  for (const file of files.keys()) {
    const root = program.functions.get(file + ':src@root');
    if (!root || root.file !== file || root.resumeKind !== 'generator') throw Error('Missing module root ' + file);
    roots.set(file, root.id);
  }
  return { files, entry, roots };
}

type Prepared = { plan: ReturnType<typeof prepareModules>; runtime: HostRuntime<HostModule> };

/** Link once per window. Opening the same package twice produces independent contexts. */
export class ModuleSession {
  declare readonly runtime: HostRuntime<HostModule>;
  private instances = new Map<string, Instance>();
  private libraries = new Map<string, Instance>();
  private declare entry: string;

  constructor(pkg: ModulePackage | Prepared, options: { globals?: object; libraries?: Record<string, Namespace> } = {}) {
    const { files, entry, roots } = 'program' in pkg ? prepareModules(pkg) : pkg.plan;
    this.entry = entry;
    if ('program' in pkg) {
      const { module, skipped } = translate(pkg.program);
      if (skipped.length) throw skipped[0].error;
      this.runtime = new HostRuntime(module, options.globals);
    } else {
      this.runtime = pkg.runtime;
    }
    for (const [key, ns] of Object.entries(options.libraries ?? {})) {
      this.libraries.set(key, { namespace: ns, cells: new Map(Object.keys(ns).map(k => [k, () => ns[k]])), own: () => ns, dependencies: [], state: 'done' });
    }
    for (const [file, record] of files) {
      const ns = Object.create(null);
      const init = this.runtime.newClosure(roots.get(file)!, this.runtime.top) as () => Generator;
      const body = init();
      const getters = body.next().value as Cell[];
      const cells = new Map(record.locals.map((local, i) => [local, getters[i]]));
      this.instances.set(file, { namespace: ns, own: () => ns, cells, body, dependencies: [], state: 'ready' });
    }
    // Resolve by cell identity. A diamond through two star exports of the
    // same local is unambiguous. Distinct cells with that name conflict.
    const ambiguous = Symbol();
    const resolve = (mod: Instance, name: string, seen = new Set<string>()): Cell | typeof ambiguous | undefined => {
      const file = paths.get(mod);
      if (!file) return mod.cells.get(name);
      const key = JSON.stringify([file, name]);
      if (seen.has(key)) return;
      seen.add(key);
      const record = files.get(file)!;
      const binding = record.exports.get(name);
      if (typeof binding === 'string') return mod.cells.get(binding);
      if (binding) {
        const other = this.lookup(file, binding.source);
        return binding.name === null ? other.own : resolve(other, binding.name, seen);
      }
      if (name === 'default') return;
      let result: Cell | undefined;
      for (const source of record.stars) {
        const cell = resolve(this.lookup(file, source), name, seen);
        if (cell === ambiguous || (cell && result && cell !== result)) return ambiguous;
        if (cell) result = cell;
      }
      return result;
    };
    const paths = new Map([...this.instances].map(([path, mod]) => [mod, path]));
    const names = new Set<string>();
    for (const file of files.values()) for (const k of file.exports.keys()) names.add(k);
    for (const lib of this.libraries.values()) for (const k of lib.cells.keys()) names.add(k);
    for (const [file, record] of files) {
      const mod = this.instances.get(file)!;
      mod.dependencies = record.dependencies.map(source => this.lookup(file, source));
      const dynamic = async (source: unknown) => {
        const target = this.lookup(file, String(source));
        // Coerce the specifier now, but let the caller finish before running module code.
        await Promise.resolve();
        return this.evaluate(target);
      };
      const slots: Cell[] = [() => dynamic];
      for (const { source, name } of record.imports.values()) {
        const target = this.lookup(file, source);
        const read = name === null ? target.own : resolve(target, name);
        if (!read || read === ambiguous) throw SyntaxError('Missing or ambiguous import ' + name);
        slots.push(read);
      }
      this.runtime.moduleBindings.set(file, slots);
      for (const key of [...names].sort()) {
        const get = resolve(mod, key);
        if (get && get !== ambiguous) Object.defineProperty(mod.namespace, key, { get, enumerable: true });
        else if (record.exports.has(key)) throw SyntaxError('Missing or ambiguous export ' + key);
      }
      Object.defineProperty(mod.namespace, Symbol.toStringTag, { value: 'Module' });
      Object.freeze(mod.namespace);
    }
  }

  private lookup(file: string, source: string): Instance {
    const relative = source.startsWith('./') || source.startsWith('../');
    const target = relative ? this.instances.get(canonical(file.slice(0, file.lastIndexOf('/') + 1) + source)) : this.libraries.get(source);
    if (!target) throw Error('Unknown module ' + source);
    return target;
  }

  private evaluate(mod: Instance): Namespace {
    if (mod.state === 'failed') throw mod.error;
    if (mod.state === 'ready') {
      mod.state = 'running';
      try {
        for (const dependency of mod.dependencies) this.evaluate(dependency);
        mod.body!.next();
        mod.body = undefined;
        mod.state = 'done';
      } catch (error) {
        mod.state = 'failed';
        mod.error = error;
        throw error;
      }
    }
    return mod.namespace;
  }

  run(): Namespace {
    return this.evaluate(this.instances.get(this.entry)!);
  }
}

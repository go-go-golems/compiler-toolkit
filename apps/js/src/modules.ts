// A closed source package. Only records and bytecode cross the worker boundary.
// A session owns all mutable bindings, namespaces and evaluation state.
import { parse } from 'acorn';
import { compileTree } from './front/generate.ts';
import { boundIdentifiers } from './front/scopes.ts';
import type { BytecodeFunction, Program } from './program.ts';
import { HostRuntime } from './runtime.ts';
import { translate } from './translate.ts';
import { verifyFunction } from './verify.ts';

type Node = { type: string; start: number; end: number; [key: string]: any };
type Link = { source: string; name: string | null };
interface FileRecord {
  dependencies: string[];
  imports: Map<string, Link>;
  exports: Map<string, string | Link>;
  stars: string[];
  locals: string[];
}
export interface ModulePackage {
  entry: string;
  files: Map<string, FileRecord>;
  program: Program;
}

function canonical(path: string): string {
  const parts: string[] = [];
  if (path.startsWith('/') || path.includes('\\') || path.includes('\0')) throw Error('Module is outside this package');
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part !== '..') parts.push(part);
    else if (!parts.pop()) throw Error('Module is outside this package');
  }
  if (!parts.length) throw Error('Empty module path');
  return parts.join('/');
}

function compileFile(file: string, text: string, functions: Map<string, BytecodeFunction>): FileRecord {
  const tree = parse(text, { ecmaVersion: 'latest', sourceType: 'module' }) as Node;
  const record: FileRecord = { dependencies: [], imports: new Map(), exports: new Map(), stars: [], locals: [] };
  const body: Node[] = [];
  const name = (n: Node): string => n.name ?? n.value;
  for (const n of tree.body) {
    const source = n.source?.value;
    if (typeof source === 'string') record.dependencies.push(source);
    const d = n.declaration;
    switch (n.type) {
      case 'ImportDeclaration':
        for (const s of n.specifiers) record.imports.set(s.local.name, {
          source, name: s.imported ? name(s.imported) : s.type === 'ImportDefaultSpecifier' ? 'default' : null,
        });
        break;
      case 'ExportAllDeclaration':
        if (n.exported) record.exports.set(name(n.exported), { source, name: null });
        else record.stars.push(source);
        break;
      case 'ExportNamedDeclaration':
        if (d) {
          body.push(d);
          const ids = d.id ? [d.id] : d.declarations.flatMap((v: Node) => boundIdentifiers(v.id));
          for (const id of ids) record.exports.set(id.name, id.name);
        }
        for (const s of n.specifiers) record.exports.set(name(s.exported), source === undefined ? name(s.local) : { source, name: name(s.local) });
        break;
      case 'ExportDefaultDeclaration': {
        const local = d.id?.name ?? '\0default';
        record.exports.set('default', local);
        const id = { type: 'Identifier', name: local, start: d.start, end: d.end };
        if (d.type === 'FunctionDeclaration' || d.type === 'ClassDeclaration') body.push({ ...d, id: d.id ?? id });
        else body.push({ ...n, type: 'VariableDeclaration', kind: 'const', declarations: [{ type: 'VariableDeclarator', id, init: d }] });
        break;
      }
      default: body.push(n);
    }
  }
  // Yield getters after declaration instantiation. Captures use the existing
  // context slots, including the lexical hole until an initializer executes.
  for (const [key, value] of record.exports) if (typeof value === 'string') {
    const link = record.imports.get(value);
    if (link) record.exports.set(key, link);
    else if (!record.locals.includes(value)) record.locals.push(value);
  }
  const at = { start: 0, end: 0 };
  const elements = record.locals.map((local, i) => ({
    ...at, type: 'ArrowFunctionExpression', params: [], address: 'binding@' + i,
    body: { ...at, type: 'Identifier', name: local },
  }));
  tree.generator = true;
  tree.file = file;
  tree.importSlots = new Map(['\0import', ...record.imports.keys()].map((k, i) => [k, i]));
  tree.body = [{ ...at, type: 'ExpressionStatement', expression: {
    ...at, type: 'YieldExpression', argument: { ...at, type: 'ArrayExpression', elements },
  } }, ...body];
  const { program, refused } = compileTree(tree);
  if (refused.length) throw refused[0].error;
  const prefix = file + ':';
  for (const f of program.functions.values()) {
    f.id = prefix + f.id;
    f.address = prefix + f.address;
    f.key = prefix + f.key;
    for (const c of f.constants) if (c.kind === 'function') c.address = prefix + c.address;
    functions.set(f.address, f);
  }
  return record;
}

export function compileModules(entry: string, sources: Record<string, string>): ModulePackage {
  const files = new Map<string, FileRecord>();
  const functions = new Map<string, BytecodeFunction>();
  for (const [path, text] of Object.entries(sources)) {
    const file = canonical(path);
    if (files.has(file)) throw Error('Duplicate module ' + file);
    files.set(file, compileFile(file, text, functions));
  }
  entry = canonical(entry);
  const root = functions.get(entry + ':src@root');
  if (!root) throw Error('Missing entry ' + entry);
  return { entry, files, program: { strict: true, root, functions } };
}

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

/** Link once per window. Opening the same package twice produces independent contexts. */
export class ModuleSession {
  declare readonly runtime: HostRuntime;
  private instances = new Map<string, Instance>();
  private libraries = new Map<string, Instance>();
  private declare entry: string;

  constructor(pkg: ModulePackage, options: { globals?: object; libraries?: Record<string, Namespace> } = {}) {
    const { files, program, entry } = pkg;
    this.entry = entry;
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
    const { module, skipped } = translate(program);
    if (skipped.length) throw skipped[0].error;
    this.runtime = new HostRuntime(module, options.globals);
    for (const [key, ns] of Object.entries(options.libraries ?? {})) {
      this.libraries.set(key, { namespace: ns, cells: new Map(Object.keys(ns).map(k => [k, () => ns[k]])), own: () => ns, dependencies: [], state: 'done' });
    }
    for (const [file, record] of files) {
      const ns = Object.create(null);
      const root = program.functions.get(file + ':src@root');
      if (!root || root.file !== file || root.resumeKind !== 'generator') throw Error('Missing module root ' + file);
      const init = this.runtime.newClosure(root.id, this.runtime.top) as () => Generator;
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

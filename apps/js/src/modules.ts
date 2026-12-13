// A closed source package. Only records and bytecode cross the worker boundary.
import { parse } from 'acorn';
import { compileTree } from './front/generate.ts';
import { boundIdentifiers } from './front/scopes.ts';
import { canonical } from './module-package.ts';
import type { FileRecord, ModulePackage } from './module-package.ts';
import type { BytecodeFunction } from './program.ts';

type Node = { type: string; start: number; end: number; [key: string]: any };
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

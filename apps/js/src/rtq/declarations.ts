import { RtqError } from './ast.ts';
import type { CallableDecl, ClassDecl, ExternDecl, Pos, TypeExpr } from './ast.ts';
import { MACHINE_NAMES, NARROW, SMI, findField, isMachine, isTagged, lineage, machine, show, tagged } from './types.ts';
import type { ClassType, MachineName, TaggedType, Type } from './types.ts';
import type { Checker, Callable } from './check.ts';

// ---------------------------------------------------------------- declarations
export function declarations(checker: Checker): void {
  const typeNames = new Set<string>([...MACHINE_NAMES, 'Smi']);
  const claim = (pos: Pos, name: string) => {
    if (typeNames.has(name)) throw new RtqError(pos, `${name} is declared twice (types and classes share one namespace)`);
    typeNames.add(name);
  };
  const classDecls: ClassDecl[] = [];
  const callableDecls: (CallableDecl | ExternDecl)[] = [];
  for (const f of checker.files)
    for (const d of f.decls) {
      if (d.kind === 'class') {
        claim(d.pos, d.name);
        if (d.transient) throw new RtqError(d.pos, `transient class ${d.name}: transient types come in phase 4`);
        classDecls.push(d);
        checker.out.classes.set(d.name, { kind: 'class', layouts: new Map(), name: d.name, parent: null, decl: d, fields: [], indexed: null, abstract: d.abstract, types: { own: null, first: 0, last: -1 } });
      } else if (d.kind === 'type') {
        claim(d.pos, d.name);
        checker.aliases.set(d.name, d);
      } else {
        if (callableDecls.some(c => c.name === d.name)) throw new RtqError(d.pos, `${d.name} is declared twice`);
        callableDecls.push(d);
      }
    }
  for (const d of classDecls) {
    const c = checker.out.classes.get(d.name)!;
    if (d.extends !== null) {
      const p = checker.out.classes.get(d.extends);
      if (!p) throw new RtqError(d.pos, `class ${d.name} extends ${d.extends}, which is not a class`);
      for (let k: ClassType | null = p; k; k = k.parent) if (k === c) throw new RtqError(d.pos, `class ${d.name} extends itself through ${d.extends}`);
      c.parent = p;
    }
  }
  for (const d of classDecls) {
    const c = checker.out.classes.get(d.name)!;
    d.fields.forEach((f, k) => {
      if (findField(c, f.name) || lineage(c).some(x => x.indexed?.name === f.name)) throw new RtqError(f.pos, `${d.name}.${f.name} is declared twice (in ${d.name} or a class it extends)`);
      const type = resolveType(checker, f.type);
      if (isMachine(type, 'void') || isMachine(type, 'never')) throw new RtqError(f.pos, `${d.name}.${f.name}: a field holds a value, not ${show(type)}`);
      if (f.index !== null) {
        if (k !== d.fields.length - 1) throw new RtqError(f.pos, `${d.name}.${f.name}[${f.index}]: an indexed field is the last field of its class`);
        if (lineage(c).some(x => x.indexed)) throw new RtqError(f.pos, `${d.name}.${f.name}[${f.index}]: ${d.name} already has an indexed field`);
        const len = findField(c, f.index);
        if (!len || !isMachine(len.type, 'int32')) throw new RtqError(f.pos, `${d.name}.${f.name}[${f.index}]: ${f.index} must be an int32 field of ${d.name}`);
        c.indexed = { name: f.name, length: f.index, type };
        return;
      }
      if (lineage(c).some(x => x.indexed)) throw new RtqError(f.pos, `${d.name}.${f.name}: a class with an indexed field (inherited) has no fields after it`);
      c.fields.push({ name: f.name, type });
    });
  }
  numberClasses(checker);
  for (const d of checker.aliases.values()) alias(checker, d.name, d.pos);
  for (const d of callableDecls) checker.out.callables.set(d.name, signature(checker, d));
}

/** instance types: each concrete class one, in a preorder walk of the class tree, so that the subclasses of a class
 * have contiguous instance types and "is a C" is one range test (as V8 numbers them) */
function numberClasses(checker: Checker): void {
  let next = 1;
  const visit = (c: ClassType): void => {
    c.types.first = next;
    if (!c.abstract) c.types.own = next++;
    for (const k of checker.out.classes.values()) if (k.parent === c) visit(k);
    c.types.last = next - 1;
  };
  for (const c of checker.out.classes.values()) if (!c.parent) visit(c);
}

/** a variable, parameter or result cannot have a narrow type: only a field can */
export function requireValue(t: Type, pos: Pos, what: string): Type {
  if (t.kind === 'machine' && NARROW.has(t.name)) throw new RtqError(pos, `${what}: ${t.name} is the type of a field's elements; a value of one is an int32`);
  return t;
}

function alias(checker: Checker, name: string, pos: Pos): Type {
  const done = checker.resolved.get(name);
  if (done) return done;
  if (checker.resolving.has(name)) throw new RtqError(pos, `type ${name} is defined through itself`);
  checker.resolving.add(name);
  const t = resolveType(checker, checker.aliases.get(name)!.type);
  checker.resolving.delete(name);
  const named: Type = t.kind === 'tagged' ? { ...t, alias: name } : t;
  checker.resolved.set(name, named);
  return named;
}

export function resolveType(checker: Checker, e: TypeExpr): Type {
  if (e.kind === 'union') {
    const members = e.members.map(m => resolveType(checker, m));
    const bad = members.find(m => !isTagged(m));
    if (bad) throw new RtqError(e.pos, `${checker.text(e.pos)}: a union of tagged types only, and ${show(bad)} is a machine type`);
    return tagged((members as TaggedType[]).flatMap(m => m.atoms));
  }
  if (e.args.length) throw new RtqError(e.pos, `${checker.text(e.pos)}: generic types come in phase 4`);
  if ((MACHINE_NAMES as readonly string[]).includes(e.name)) return machine(e.name as MachineName);
  if (e.name === 'Smi') return tagged([SMI], 'Smi');
  const c = checker.out.classes.get(e.name);
  if (c) return tagged([c], c.name);
  if (checker.aliases.has(e.name)) return alias(checker, e.name, e.pos);
  throw new RtqError(e.pos, `unknown type ${e.name}`);
}

function signature(checker: Checker, d: CallableDecl | ExternDecl): Callable {
  const what = d.kind === 'extern' ? `extern ${d.what} ${d.name}` : `${d.kind} ${d.name}`;
  if (d.kind === 'extern' && d.what === 'runtime') throw new RtqError(d.pos, `${what}: extern runtime functions are module imports, which come in phase 4`);
  if (d.sig.implicit.length) throw new RtqError(d.sig.implicit[0].pos, `${what}: implicit parameters come with the context (phase 4)`);
  if (d.kind !== 'extern' && d.typeParams.length) throw new RtqError(d.typeParams[0].pos, `${what}: generic macros come in phase 4`);
  if (d.kind !== 'extern' && !d.body) throw new RtqError(d.pos, `${what} has no body`);
  if (d.kind === 'extern' && !checker.catalog.externs.has(d.name)) throw new RtqError(d.pos, `${what} has no binding`);
  if (d.kind === 'builtin' && d.sig.labels.length)
    throw new RtqError(d.sig.labels[0].pos, `${what}: a builtin is a function of its own and cannot jump into its caller's blocks, so it has no labels (make it a macro)`);
  const params = d.sig.params.map(p => {
    const type = requireValue(resolveType(checker, p.type), p.pos, what);
    if (isMachine(type, 'void') || isMachine(type, 'never')) throw new RtqError(p.pos, `${what}: a parameter of type ${show(type)}`);
    return { name: p.name, type };
  });
  if (d.kind !== 'extern') {
    const names = new Set<string>();
    for (const p of d.sig.params) {
      if (names.has(p.name!)) throw new RtqError(p.pos, `${what}: two parameters named ${p.name}`);
      names.add(p.name!);
    }
  }
  return {
    kind: d.kind === 'extern' ? 'extern' : d.kind,
    name: d.name,
    params,
    result: requireValue(resolveType(checker, d.sig.result), d.sig.result.pos, what),
    labels: d.sig.labels.map(l => ({ name: l.name, types: l.types.map(t => resolveType(checker, t)) })),
    transitioning: d.transitioning,
    decl: d,
  };
}

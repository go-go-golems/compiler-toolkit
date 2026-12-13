import { resolveType } from './declarations.ts';
import { RtqError } from './ast.ts';
import type { Case, Expr, Pos } from './ast.ts';
import { isSubtype, isTagged, machine, minus, narrow, show, tagged } from './types.ts';
import type { ClassType, TaggedType } from './types.ts';
import type { Checker, CaseTest, TypeTest } from './check.ts';
import { Scope } from './scope.ts';
import type { Ctx } from './scope.ts';

export function typeswitch(checker: Checker, subject: Expr, cases: Case[], ctx: Ctx): boolean {
  const st = checker.expr(subject, ctx);
  const what = checker.text(subject.pos);
  if (!isTagged(st)) throw new RtqError(subject.pos, `typeswitch (${what}): ${what} is ${show(st)}; a typeswitch tells tagged types apart`);
  let left: TaggedType = st;
  let falls = false;
  cases.forEach((c, i) => {
    const ct = resolveType(checker, c.type);
    if (!isTagged(ct)) throw new RtqError(c.type.pos, `case (${checker.text(c.type.pos)}): ${show(ct)} is a machine type`);
    const m = narrow(left, ct);
    if (!m.atoms.length)
      throw new RtqError(c.pos, `case (${checker.text(c.type.pos)}) can never match: ${left.atoms.length ? `what is left of ${what} is ${show(left)}` : `the cases before match all of ${what}`}`);
    const rest = minus(left, ct);
    let test: CaseTest;
    if (i === cases.length - 1) {
      if (rest.atoms.length) throw new RtqError(c.pos, `typeswitch (${what}): ${show(rest)} is not matched (${what} has type ${show(st)}, and the last case matches ${show(ct)})`);
      test = null;
    } else if (m.atoms.every(a => a.kind === 'smi')) test = 'smi';
    else if (m.atoms.every(a => a.kind !== 'smi') && rest.atoms.every(a => a.kind === 'smi')) test = 'heap-object';
    else if (m.atoms.length === 1 && m.atoms[0].kind === 'class') {
      const k = m.atoms[0];
      const smi = left.atoms.some(a => a.kind === 'smi');
      const map = fixedMap(checker, k);
      test = map !== null ? { map, smi } : { range: [k.types.first, k.types.last], smi };
    } else throw new RtqError(c.pos, `case (${checker.text(c.type.pos)}): telling ${show(m)} from ${show(rest)} takes more than one test (a case of one class, Smi, or every heap object)`);
    checker.out.tests.set(c, test);
    checker.out.bindings.set(c, m);
    const scope = new Scope(ctx.scope);
    if (c.name !== null) scope.vars.set(c.name, { type: m, mutable: false, what: 'const' });
    falls = checker.stmt(c.body, { ...ctx, scope }) || falls;
    left = rest;
  });
  return falls;
}

/** the map every object of class c has (catalog), when no class extends c; else null */
function fixedMap(checker: Checker, c: ClassType): number | null {
  if (!checker.catalog.maps.has(c.name)) return null;
  for (const k of checker.out.classes.values()) if (k.parent === c) return null;
  return checker.catalog.maps.get(c.name)!;
}

/** how a value of type `from` is tested for type `to` */
export function typeTest(checker: Checker, from: TaggedType, to: TaggedType, pos: Pos): TypeTest {
  const acceptSmi = to.atoms.some(a => a.kind === 'smi');
  const mayBeSmi = from.atoms.some(a => a.kind === 'smi');
  const fromClasses = from.atoms.filter(a => a.kind === 'class') as ClassType[];
  const toClasses = narrow(tagged(fromClasses), to).atoms.filter(a => a.kind === 'class') as ClassType[];
  let heap: TypeTest['heap'];
  if (!toClasses.length) heap = 'none';
  else if (fromClasses.every(a => toClasses.some(b => isSubtype(tagged([a]), tagged([b]))))) heap = 'all';
  else if (toClasses.length === 1) {
    const k = toClasses[0];
    const map = fixedMap(checker, k);
    heap = map !== null ? { map } : { range: [k.types.first, k.types.last] };
  } else throw new RtqError(pos, `testing ${show(from)} for ${show(to)} takes more than one class test`);
  return { acceptSmi, mayBeSmi, heap };
}

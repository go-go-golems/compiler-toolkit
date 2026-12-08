// Validation of the function-type subset of recursive types. A group is identified by its structure, including
// relative references to members of the same group. External references point to already closed groups.

import { invalid, isRef, refParts, sameFuncType } from '@go-go-golems/ctk-mid';
import type { FuncType, ValType } from '@go-go-golems/ctk-mid';

interface ClosedGroup {
  id: number;
  shape: string;
  dependencies: ClosedGroup[];
}
interface Projection {
  group: ClosedGroup;
  index: number;
}

export function checkTypeIndex(type: ValType, limit: number): void {
  if (!isRef(type)) return;
  const { heap } = refParts(type);
  if (typeof heap === 'number' && heap >= limit) throw invalid(`unknown type ${heap}`);
}

/** Compare refinements within one module. The closed keys also equate duplicate definitions. */
export function valueTypeFits(actual: ValType, expected: ValType, types: FuncType[]): boolean {
  if (actual === expected) return true;
  if (!isRef(actual) || !isRef(expected)) return false;
  const a = refParts(actual);
  const b = refParts(expected);
  if (a.nullable && !b.nullable) return false;
  if (a.heap === b.heap) return true;
  if (typeof a.heap !== 'number') return false;
  if (b.heap === 'func') return true;
  if (typeof b.heap !== 'number') return false;
  let index: number | undefined = a.heap;
  while (index !== undefined) {
    if (index === b.heap || sameFuncType(types[index], types[b.heap])) return true;
    index = types[index].declaration?.supers[0];
  }
  return false;
}

export function sequenceFits(actual: readonly ValType[], expected: readonly ValType[], types: FuncType[]): boolean {
  return actual.length === expected.length && actual.every((t, i) => valueTypeFits(t, expected[i], types));
}

/** Assign stable, module-independent identities to the types that cannot be represented by plain signature bytes. */
export function closeFunctionTypes(types: FuncType[]): void {
  if (!types.some(t => t.declaration || [...t.params, ...t.results].some(x => x.startsWith('(ref ')))) return;
  const projections: Projection[] = [];
  const groups = new Map<string, ClosedGroup>();
  for (let first = 0; first < types.length;) {
    const end = first + (types[first].declaration?.size ?? 1);
    const members = types.slice(first, end);
    const dependencies: ClosedGroup[] = [];
    const use = (index: number) => {
      if (index >= first) return ['local', index - first];
      const dep = projections[index];
      let ordinal = dependencies.indexOf(dep.group);
      if (ordinal === -1) {
        ordinal = dependencies.length;
        dependencies.push(dep.group);
      }
      return ['group', ordinal, dep.index];
    };
    const value = (t: ValType) => {
      checkTypeIndex(t, end);
      if (!isRef(t)) return t;
      const { heap, nullable } = refParts(t);
      return [nullable, typeof heap === 'number' ? use(heap) : heap];
    };
    const shape = JSON.stringify(members.map((member, i) => {
      const supers = member.declaration?.supers ?? [];
      if (supers.length > 1) throw invalid('multiple supertypes');
      for (const s of supers) {
        if (s >= first + i) throw invalid(`unknown supertype ${s}`);
        if (types[s].declaration?.final !== false) throw invalid('supertype is final');
      }
      return [member.declaration?.final ?? true, supers.map(use), member.params.map(value), member.results.map(value)];
    }));
    const id = JSON.stringify([shape, dependencies.map(d => d.id)]);
    let group = groups.get(id);
    if (!group) {
      group = { id: groups.size, shape, dependencies };
      groups.set(id, group);
    }
    const extended = members.length > 1 || dependencies.length > 0 || members.some(t =>
      t.declaration?.final === false || t.declaration?.supers.length ||
      [...t.params, ...t.results].some(x => x.startsWith('(ref ')));
    if (extended) {
      // Traverse the interned DAG in encounter order. Equal groups can refer to equal prior definitions at
      // different original indices, and children shared in the DAG are serialized only once.
      const seen = new Map<ClosedGroup, number>([[group, 0]]);
      const work = [group];
      const closed: [string, number[]][] = [];
      for (const g of work) {
        closed.push([g.shape, g.dependencies.map(d => {
          let n = seen.get(d);
          if (n === undefined) {
            n = work.length;
            seen.set(d, n);
            work.push(d);
          }
          return n;
        })]);
      }
      members.forEach((t, index) => { t.canonical = JSON.stringify([index, closed]); });
    }
    members.forEach((member, index) => {
      projections.push({ group, index });
      const superIndex = member.declaration?.supers[0];
      if (superIndex === undefined) return;
      const parent = types[superIndex];
      if (!sequenceFits(parent.params, member.params, types) || !sequenceFits(member.results, parent.results, types))
        throw invalid('invalid function subtype');
    });
    first = end;
  }
}

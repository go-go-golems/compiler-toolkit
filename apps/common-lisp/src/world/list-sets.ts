import { typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import { list, spine, unpack } from './list.ts';
import type { Machine } from './machine.ts';
import type { Registration } from './primitives.ts';
import { options, selection } from './selection.ts';
import type { World } from './world.ts';

export function installListSets(w: World, machine: Machine | undefined, { one, test }: Registration) {
  const { heap: h, nil } = w;
  const { key, comparison, keyed, tests, matches } = selection(w, machine);

  // Even identical leaves must reach a user test. Keep pending siblings
  // live through allocations and release them on non-local transfers.
  test('TREE-EQUAL', [2], args => {
    const match = comparison(options(w, args, 2, ...tests));
    const pending = [args[1], args[0]];
    const release = h.roots(() => pending);
    try {
      while (pending.length) {
        const a = pending.pop()!, b = pending.pop()!;
        const pair = h.kind(a) === 'pair';
        if (pair !== (h.kind(b) === 'pair')) return false;
        if (pair) pending.push(h.get(b, 1), h.get(a, 1), h.get(b, 0), h.get(a, 0));
        else if (!match(a, b)) return false;
      }
      return true;
    } finally { release(); }
  });

  // MEMBER returns the original cons. Both association searches return
  // the pair itself, including when its value is a dotted tail.
  for (const op of ['MEMBER', 'ASSOC', 'RASSOC']) {
    for (const suffix of ['', '-IF', '-IF-NOT']) one(op + suffix, [2], args => h.scope(keep => {
      const get = options(w, args, 2, 'KEY', ...(suffix ? [] : tests));
      const match = matches(get, args[0], suffix), project = key(get);
      const { cells, tail } = spine(h, args[1]);
      if (tail !== nil) typeFault(w, tail, 'LIST', 'expected a proper list');
      cells.forEach(keep);
      for (const cell of cells) {
        const item = h.get(cell, 0);
        if (op === 'MEMBER') {
          if (match(project(item))) return cell;
        } else if (item !== nil) {
          if (h.kind(item) !== 'pair') typeFault(w, item, 'CONS', 'expected a cons');
          keep(item);
          if (match(project(h.get(item, op === 'ASSOC' ? 0 : 1)))) return item;
        }
      }
      return nil;
    }));
  }

  one('ADJOIN', [2], args => h.scope(keep => {
    const [item, xs] = args;
    const get = options(w, args, 2, 'KEY', ...tests), project = key(get), test = comparison(get);
    const sought = keep(project(item));
    for (const value of unpack(w, xs).map(keep)) if (test(sought, project(value))) return xs;
    return h.cons(item, xs);
  }));

  // The N variants permit reuse of list cells. Building a fresh prefix
  // for both variants also works when the arguments share a tail.
  for (const op of ['SUBSETP', 'INTERSECTION', 'SET-DIFFERENCE', 'UNION', 'SET-EXCLUSIVE-OR']) {
    const run = (args: Word[]) => h.scope(keep => {
      const get = options(w, args, 2, 'KEY', ...tests), test = keyed(get, comparison(get));
      const left = unpack(w, args[0]).map(keep), right = unpack(w, args[1]).map(keep);
      const matched = op === 'SET-EXCLUSIVE-OR' ? new Set<number>() : undefined;
      const result: Word[] = [];
      for (const x of left) {
        let found = false;
        for (let j = 0; j < right.length; j++) {
          if (!test(x, right[j])) continue;
          found = true;
          // A single left key may exclude several right keys. Do not
          // reverse the user's predicate to test the other direction.
          if (!matched) break;
          matched.add(j);
        }
        if (op === 'SUBSETP') {
          if (!found) return nil;
        } else if (found === (op === 'INTERSECTION')) result.push(x);
      }
      if (op === 'SUBSETP') return w.t;
      if (matched) for (let j = 0; j < right.length; j++) if (!matched.has(j)) result.push(right[j]);
      return list(h, result, op === 'UNION' ? args[1] : nil);
    });
    one(op, [2], run);
    if (op !== 'SUBSETP') one('N' + op, [2], run);
  }
}

import { key } from './classes.ts';
import type { Classes, Id, Node } from './classes.ts';
import { Expr } from './expr.ts';
import type { Program, V } from './expr.ts';
import type { Search } from './saturate.ts';

type Choice = { node: Node; cost: number };

/** Additive weights per node occurrence. Pure positive integers preserve the finite-derivation proof. */
export type Weight = (node: Readonly<Node>) => number;

export function cheapest(classes: Classes, weight: Weight = () => 1) {
  const choices = new Map<Id, Choice>();
  let changed: boolean;
  do {
    changed = false;
    for (const [id, alternatives] of classes) {
      for (const node of alternatives) {
        const local = weight(node);
        if (!Number.isSafeInteger(local) || local <= 0) throw new Error('expected a positive integer node weight');
        const cost = node.args.reduce((sum, child) => sum + (choices.get(child)?.cost ?? Infinity), local);
        if (cost === Infinity) continue;
        if (!Number.isSafeInteger(cost)) throw new Error('tree cost exceeds integer precision');
        const best = choices.get(id);
        if (!best || cost < best.cost || (cost === best.cost && key(node) < key(best.node))) {
          choices.set(id, { node, cost });
          changed = true;
        }
      }
    }
  } while (changed);
  return choices;
}

export function extract(input: Program, search: Search, weight?: Weight) {
  const choices = cheapest(search.classes, weight);
  const output = Expr.module();
  const classOf = new Map<number, Id>();
  output.fn('f', input.fn('f').params.map(p => p.name), (b, ...params) => {
    const emitted = new Map<Id, V>();
    function emit(id: Id): V {
      const known = emitted.get(id);
      if (known) return known;
      const { node } = choices.get(id)!;
      let v: V;
      switch (node.op) {
        case 'param': v = params[node.payload!]; break;
        case 'const': v = b.const(node.payload!); break;
        case 'add': case 'mul': v = b[node.op](emit(node.args[0]), emit(node.args[1])); break;
        case 'twice': v = b.twice(emit(node.args[0])); break;
        case 'shift': v = b.shift(emit(node.args[0])); break;
      }
      emitted.set(id, v);
      classOf.set(v.id!, id);
      return v;
    }
    b.ret(emit(search.root));
  });
  return { output, cost: choices.get(search.root)!.cost, choices, classOf };
}

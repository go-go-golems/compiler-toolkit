import { key } from './classes.ts';
import type { Classes, Id, Node } from './classes.ts';
import { Expr } from './expr.ts';
import type { Program, V } from './expr.ts';
import type { Search } from './saturate.ts';

type Choice = { node: Node; cost: number };

/** Unit AST cost. Every selected edge decreases cost, even if the class graph has cycles. */
export function cheapest(classes: Classes) {
  const choices = new Map<Id, Choice>();
  let changed: boolean;
  do {
    changed = false;
    for (const [id, alternatives] of classes) {
      for (const node of alternatives) {
        const cost = node.args.reduce((sum, child) => sum + (choices.get(child)?.cost ?? Infinity), 1);
        if (cost === Infinity) continue;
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

export function extract(input: Program, search: Search) {
  const choices = cheapest(search.classes);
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
        case 'add': v = b.add(emit(node.args[0]), emit(node.args[1])); break;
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

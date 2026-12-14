import { tk } from '@go-go-golems/compiler-toolkit';
import type { Plan } from './compile.ts';
import type { Value } from './terms.ts';
import { probe } from './tables.ts';
import { reify, unify } from './unify.ts';
import type { Substitution, Work } from './unify.ts';

function ground(t: Value): boolean {
  return typeof t !== 'object' || t === null || ('head' in t && ground(t.head) && ground(t.tail));
}

export function run(plan: Plan) {
  const answers: Value[][] = [];
  const work: Work = { attempts: 0, checks: 0, visits: 0, lookups: 0, rows: 0, probes: 0 };
  const stack: [number, Substitution][] = [[plan.entry, null]];
  while (stack.length) {
    const [pc, s] = stack.pop()!;
    const node = plan.nodes[pc];
    switch (node.kind) {
      case 'choice':
        for (let i = node.targets.length - 1; i >= 0; --i) stack.push([node.targets[i], s]);
        break;
      case 'accept':
        answers.push(reify(plan.outputs, s, work));
        break;
      case 'reject':
        break;
      case 'scan': {
        const rows = node.index ? probe(node.index, node.args, s, work) : node.table.rows;
        work.rows += rows.length;
        // Reverse the push order to preserve declaration order, including duplicates.
        for (let i = rows.length - 1; i >= 0; --i) {
          let u: Substitution | undefined = s;
          for (let col = 0; col < node.args.length && u !== undefined; ++col) {
            u = unify(node.args[col], rows[i][col], u, node.proof, work);
          }
          if (u !== undefined) stack.push([node.next, u]);
        }
        break;
      }
      case 'unify': {
        if (tk.checks() && node.proof && !ground(reify([node[node.proof]], s, { ...work })[0])) {
          throw new Error('groundness proof failed at ' + node.source);
        }
        const result = unify(node.left, node.right, s, node.proof, work);
        if (result !== undefined) stack.push([node.next, result]);
        break;
      }
    }
  }
  return { answers, work };
}

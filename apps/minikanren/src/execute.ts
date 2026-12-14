import { tk } from '@go-go-golems/compiler-toolkit';
import type { Plan } from './compile.ts';
import { mapVars } from './terms.ts';
import type { Value } from './terms.ts';
import { probe } from './tables.ts';
import type { Row } from './tables.ts';
import { reify, unify } from './unify.ts';
import type { Substitution, Work } from './unify.ts';

export interface SearchOptions { limit?: number; maxSteps?: number }
export interface SearchResult {
  answers: Value[][];
  work: Work;
  stopped: 'exhausted' | 'limit' | 'steps';
}

interface Frame {
  first: number;
  slots: Value[];
  next: number;
  caller?: Frame;
}

interface State {
  pc: number;
  s: Substitution;
  frame?: Frame;
  scan?: { args: Value[]; rows: readonly Row[]; offset: number };
}

function ground(t: Value): boolean {
  return typeof t !== 'object' || t === null || ('head' in t && ground(t.head) && ground(t.tail));
}

// The root query already uses runtime IDs. An activation's formal slots
// contain complete caller terms, including any variables shared between them.
function resolve(value: Value, frame?: Frame): Value {
  return frame ? mapVars(value, id => frame.slots[id - frame.first]) : value;
}

export function run(plan: Plan, { limit, maxSteps }: SearchOptions = {}): SearchResult {
  const answers: Value[][] = [];
  const work: Work = {
    steps: 0, calls: 0, peakPending: 0,
    attempts: 0, checks: 0, visits: 0, lookups: 0, rows: 0, probes: 0,
  };
  let fresh = plan.variables;
  let stack: State[] = [{ pc: plan.entry, s: null }];
  let suspended: State[] = [];
  if (limit === 0) return { answers, work, stopped: 'limit' };

  while (stack.length || suspended.length) {
    work.peakPending = Math.max(work.peakPending, stack.length + suspended.length);
    if (work.steps === maxSteps) return { answers, work, stopped: 'steps' };
    // A whole wave crosses exactly one more recursive boundary. Reversing
    // once per wave makes pop() resume suspended callees in encounter order.
    if (!stack.length) {
      stack = suspended.reverse();
      suspended = [];
    }
    work.steps++;
    const { pc, s, frame, scan } = stack.pop()!;
    const node = plan.nodes[pc];
    switch (node.kind) {
      case 'choice':
        for (let i = node.targets.length - 1; i >= 0; --i) stack.push({ pc: node.targets[i], s, frame });
        break;
      case 'call': {
        const proc = plan.procedures.get(node.name)!;
        const slots = node.args.map(arg => resolve(arg, frame));
        while (slots.length < proc.end - proc.first) slots.push({ variable: fresh++ });
        // A tail call inherits its caller's return address and drops the frame.
        const tail = plan.nodes[node.next].kind === 'return';
        suspended.push({ pc: proc.entry, s, frame: {
          first: proc.first, slots,
          next: tail ? frame!.next : node.next, caller: tail ? frame!.caller : frame,
        } });
        work.calls++;
        break;
      }
      case 'return':
        stack.push({ pc: frame!.next, s, frame: frame!.caller });
        break;
      case 'accept':
        answers.push(reify(plan.outputs, s, work));
        if (answers.length === limit) return { answers, work, stopped: 'limit' };
        break;
      case 'reject':
        break;
      case 'scan': {
        const args = scan?.args ?? (frame ? node.args.map(arg => resolve(arg, frame)) : node.args);
        const rows = scan?.rows ?? (node.index ? probe(node.index, args, s, work) : node.table.rows);
        // Keep a cursor behind the next successful branch. A short prefix
        // should not materialize substitutions for the rest of the table.
        for (let i = scan?.offset ?? 0; i < rows.length; ++i) {
          work.rows++;
          let u: Substitution | undefined = s;
          for (let col = 0; col < args.length && u !== undefined; ++col) {
            u = unify(args[col], rows[i][col], u, node.proof, work);
          }
          if (u === undefined) continue;
          if (i + 1 < rows.length) stack.push({ pc, s, frame, scan: { args, rows, offset: i + 1 } });
          stack.push({ pc: node.next, s: u, frame });
          break;
        }
        break;
      }
      case 'unify': {
        const left = resolve(node.left, frame), right = resolve(node.right, frame);
        if (tk.checks() && node.proof) {
          const term = node.proof === 'left' ? left : right;
          if (!ground(reify([term], s, { ...work })[0])) throw new Error('groundness proof failed at ' + node.source);
        }
        const result = unify(left, right, s, node.proof, work);
        if (result !== undefined) stack.push({ pc: node.next, s: result, frame });
        break;
      }
    }
  }
  return { answers, work, stopped: 'exhausted' };
}

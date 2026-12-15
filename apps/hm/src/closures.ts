import type { Instances, Term } from './specialize.ts';
import type { Type } from './types.ts';

export type Instruction =
  | { op: 'literal'; value: number | boolean }
  | { op: 'local' | 'capture' | 'bind'; index: number }
  | { op: 'closure'; code: number }
  | { op: 'unless' | 'jump'; to: number }
  | { op: 'call' | 'fst' | 'snd' | '+' | '==' | 'pair' | 'return' };

export interface Code {
  name: string;
  type: Type;
  // Physical binding slots in the creating scope, in capture order.
  captures: number[];
  instructions: Instruction[];
}

export interface Program {
  entry: Code;
  functions: Code[];
  maxCaptures: number;
}

export function convert(instances: Instances): Program {
  const functions: Code[] = [];
  let maxCaptures = 0;
  function compile(name: string, type: Type, term: Term, locals: Map<number, number>): Code {
    const instructions: Instruction[] = [];
    const captures = new Map<number, number>();
    function load(slot: number) {
      const index = locals.get(slot);
      if (index !== undefined) instructions.push({ op: 'local', index });
      else {
        if (!captures.has(slot)) captures.set(slot, captures.size);
        instructions.push({ op: 'capture', index: captures.get(slot)! });
      }
    }
    function emit(t: Term, tail = false): void {
      switch (t.kind) {
        case 'literal': instructions.push({ op: 'literal', value: t.value }); break;
        case 'load': load(t.slot); break;
        case 'closure': {
          const f = instances.functions[t.code];
          // Frame slots 0 and 1 always hold the argument and current closure.
          const inner = new Map([[f.parameter,0]]);
          if (f.self !== undefined) inner.set(f.self,1);
          const code = compile(f.name,f.type,f.body,inner);
          functions[t.code] = code;
          // Loading here propagates grandparent captures through intermediate functions.
          for (const slot of code.captures) load(slot);
          instructions.push({ op: 'closure', code: t.code });
          break;
        }
        case 'let': {
          emit(t.rhs);
          const index = locals.size + 2;
          locals.set(t.slot,index);
          instructions.push({ op: 'bind', index });
          return emit(t.body, tail);
        }
        case 'if': {
          emit(t.test);
          const branch = { op: 'unless' as const, to: 0 };
          instructions.push(branch);
          // In tail position neither arm rejoins this frame. A call
          // immediately followed by return lets the VM drop its caller.
          if (tail) {
            emit(t.yes, true);
            branch.to = instructions.length;
            return emit(t.no, true);
          }
          emit(t.yes);
          const jump = { op: 'jump' as const, to: 0 };
          instructions.push(jump);
          branch.to = instructions.length;
          emit(t.no);
          jump.to = instructions.length;
          break;
        }
        case 'fst': case 'snd': emit(t.pair); instructions.push({ op: t.kind }); break;
        default: emit(t.left); emit(t.right); instructions.push({ op: t.kind });
      }
      if (tail) instructions.push({ op: 'return' });
    }
    emit(term, true);
    maxCaptures = Math.max(maxCaptures,captures.size);
    return { name, type, captures: [...captures.keys()], instructions };
  }
  const entry = compile('<entry>',instances.root.type,instances.root,new Map());
  if (entry.captures.length) throw Error('open entry after closure conversion');
  return { entry, functions, maxCaptures };
}

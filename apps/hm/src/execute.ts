import type { Code, Program } from './closures.ts';
import { display, equal, type Type } from './types.ts';

interface Closure {
  program: Program;
  code: Code;
  captures: Value[];
}
type Value = number | boolean | [Value, Value] | Closure;
interface Frame {
  program: Program;
  code: Code;
  captures: Value[];
  locals: Value[];
  pc: number;
}

// A closure crossing the host boundary carries its concrete use-site type.
// A generalized strict initializer can supply the same code at several types.
const external = new WeakMap<FunctionValue, Closure>();
class FunctionValue {
  readonly type: Type;
  constructor(type: Type, value: Closure) {
    this.type = type;
    external.set(this, value);
    Object.freeze(this);
  }
}
export type Result = boolean | number | readonly [Result, Result] | FunctionValue;

function encode(t: Type, v: Result): Value {
  switch (t.kind) {
    case 'Int': if (typeof v === 'number' && (v|0) === v) return v|0; break;
    case 'Bool': if (typeof v === 'boolean') return v; break;
    case 'pair':
      if (Array.isArray(v) && v.length === 2) return [encode(t.left,v[0]),encode(t.right,v[1])];
      break;
    case 'arrow':
      if (v instanceof FunctionValue && external.has(v) && equal(v.type,t)) return external.get(v)!;
  }
  throw Error('expected an argument of type ' + display(t));
}

function decode(t: Type, v: Value): Result {
  if (t.kind === 'arrow') return new FunctionValue(t, v as Closure);
  if (t.kind === 'pair') {
    const [left,right] = v as [Value,Value];
    return [decode(t.left,left),decode(t.right,right)];
  }
  return v as number | boolean;
}

export interface RunOptions {
  args?: readonly Result[];
  /** Optional instruction budget, including returns. */
  budget?: number;
}

export function run(program: Program, { args = [], budget = Infinity }: RunOptions = {}): Result {
  const stack: Value[] = [];
  const callers: Frame[] = [];
  let frame: Frame = { program, code: program.entry, captures: [], locals: [], pc: 0 };
  let result = program.entry.type, arg = 0;
  function call(fn: Closure, x: Value) {
    frame = { program: fn.program, code: fn.code, captures: fn.captures, locals: [x, fn], pc: 0 };
  }
  // Each expression leaves exactly one value on the shared operand stack.
  for (;;) {
    if (!(budget-- > 0)) throw Error('instruction budget exhausted');
    const i = frame.code.instructions[frame.pc++];
    switch (i.op) {
      case 'literal': stack.push(i.value); break;
      case 'local': stack.push(frame.locals[i.index]); break;
      case 'capture': stack.push(frame.captures[i.index]); break;
      case 'bind': frame.locals[i.index] = stack.pop()!; break;
      case 'unless': if (!stack.pop()) frame.pc = i.to; break;
      case 'jump': frame.pc = i.to; break;
      case 'closure': {
        const code = frame.program.functions[i.code];
        const captures = stack.splice(stack.length - code.captures.length);
        stack.push({ code, captures, program: frame.program });
        break;
      }
      case 'call': {
        const argument = stack.pop()!;
        const fn = stack.pop() as Closure;
        if (frame.code.instructions[frame.pc].op !== 'return') callers.push(frame);
        call(fn, argument);
        break;
      }
      case 'return':
        if (callers.length) frame = callers.pop()!;
        else if (arg < args.length) {
          if (result.kind !== 'arrow') throw Error('too many arguments');
          call(stack.pop() as Closure, encode(result.left, args[arg++]));
          result = result.right;
        } else return decode(result,stack.pop()!);
        break;
      case 'fst': case 'snd': stack.push((stack.pop() as [Value,Value])[i.op === 'fst' ? 0 : 1]); break;
      case 'pair': {
        const right = stack.pop()!;
        stack.push([stack.pop()!,right]);
        break;
      }
      case '+': stack.push(((stack.pop() as number) + (stack.pop() as number)) | 0); break;
      case '==': stack.push(stack.pop() === stack.pop()); break;
    }
  }
}

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, SsaBuilder, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import { arity, readClass } from '@go-go-golems/ctk-jvm/classfile';
import type { ClassFile, StaticMethod } from '@go-go-golems/ctk-jvm/classfile';
import { analyze } from './decode.ts';
import type { BasicBlock } from './decode.ts';

const integers = (count: number): 'i32'[] => Array(count).fill('i32');

function translate(b: AnyBuilder, args: AnyValue[], file: ClassFile, method: StaticMethod,
                   blocks: BasicBlock[], indices: Map<string, number>): void {
  const ssa = new SsaBuilder(b, integers(method.maxLocals)), ctl = new MidControl(b);
  ctl.ssa = ssa;
  // Keep all labels open until their predecessor edges, including backedges,
  // have been built. Each label's explicit parameters are the operand stack.
  const labels = new Map(blocks.map(({ pc, height }) => [pc, ctl.label('pc' + pc + '_', integers(height), true)]));
  args.forEach((v, i) => ssa.writeVar(i, b.current, v));
  ctl.goto(labels.get(0)!); // Bytecode can jump to PC 0. The Mid entry has no predecessors.
  for (const block of blocks) {
    const stack = [...ctl.bind(labels.get(block.pc)!)];
    const pop = () => stack.pop()!;
    for (const i of block.instructions) {
      b.loc(file.name + '.' + method.name + method.descriptor + '@' + i.pc, i.kind);
      switch (i.kind) {
        case 'nop': break;
        case 'const': stack.push(b['i32.const'](i.value)); break;
        case 'load': stack.push(ssa.readVar(i.slot, b.current)); break;
        case 'store': ssa.writeVar(i.slot, b.current, pop()); break;
        case 'increment': {
          const old = ssa.readVar(i.slot, b.current);
          ssa.writeVar(i.slot, b.current, b['i32.add'](old, b['i32.const'](i.amount)));
          break;
        }
        case 'dup': stack.push(stack[stack.length - 1]); break;
        case 'pop': pop(); break;
        case 'neg': stack.push(b['i32.sub'](b['i32.const'](0), pop())); break;
        case 'binary': {
          const right = pop(), left = pop();
          stack.push(b[i.mid](left, right));
          break;
        }
        case 'call': {
          const operands = stack.splice(stack.length - i.argc, i.argc);
          stack.push(b.call(...operands, { func: indices.get(i.method)!, ty: 'i32' }));
          break;
        }
        case 'return': b.ret(pop()); break;
        case 'jump': ctl.goto(labels.get(i.target)!, ...stack); break;
        case 'branch': {
          const right = i.zero ? b['i32.const'](0) : pop(), test = b[i.mid](pop(), right);
          b.br(test, labels.get(i.target)!.block.to(...stack), labels.get(i.next)!.block.to(...stack));
          ssa.edgesOut();
          break;
        }
      }
    }
    if (!b.current.terminator) ctl.goto(labels.get(block.successors[0])!, ...stack);
  }
  for (const label of labels.values()) ctl.seal(label);
}

/** Translate the static integer methods of one previously verified Java 21
 * class. Public methods become Mid exports. All methods must have distinct names. */
export function importJvm(bytes: Uint8Array): MidProgram {
  const file = readClass(bytes);
  if (!file.methods.length) throw new Error('expected at least one static JVM method');
  const m = mid.program(), indices = new Map<string, number>(), methods = new Map<string, StaticMethod>();
  for (const method of file.methods) {
    const name = method.name;
    if (indices.has(name)) throw new Error('overloaded JVM method ' + name);
    const index = m.declare(name, integers(arity(method.descriptor)), ['i32']);
    indices.set(name, index);
    methods.set(name, method);
    if (method.isPublic) m.exportFunction(name, index);
  }
  for (const method of file.methods) {
    const blocks = analyze(file, method, methods);
    m.define(indices.get(method.name)!, (b, ...args) => translate(b, args, file, method, blocks, indices));
  }
  const result = m.finish();
  result.ir.apply(tk.std.verifySSA);
  result.ir.apply(verifyMid);
  return result;
}

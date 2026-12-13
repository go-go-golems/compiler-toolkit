// Trusted javac --release 21 -g:none fixture. This reader deliberately knows only
// the constant kinds used by Input.class. It does not verify arbitrary classes.
import { tk } from '@go-go-golems/compiler-toolkit';
import { MidControl, mid, verifyMid } from '@go-go-golems/ctk-mid';

function fixtureCode(bytes) {
  let at = 0;
  function take(size) {
    if (at + size > bytes.length) throw Error('truncated fixture');
    at += size;
    return bytes.subarray(at - size, at);
  }
  const u1 = () => take(1)[0], u2 = () => take(2).readUInt16BE(), u4 = () => take(4).readUInt32BE();
  if (u4() !== 0xcafebabe || u2() !== 0 || u2() !== 65) throw Error('expected Java 21 fixture');
  const cp = Array(u2());
  for (let i = 1; i < cp.length; ++i) {
    const tag = u1();
    if (tag === 1) {
      const str = take(u2());
      if (str.some(b => b >= 128 || !b)) throw Error('fixture uses ASCII names only');
      cp[i] = str.toString('ascii');
    } else if (tag === 7) take(2); // Class
    else if (tag === 10 || tag === 12) take(4); // Methodref, NameAndType
    else throw Error('unexpected constant ' + tag);
  }
  take(6); // flags, this_class, super_class
  if (u2() || u2()) throw Error('expected no interfaces or fields');
  const methods = u2();
  for (let i = 0; i < methods; i++) {
    const flags = u2(), name = cp[u2()], descriptor = cp[u2()], attributes = u2();
    for (let j = 0; j < attributes; j++) {
      const key = cp[u2()], payload = take(u4());
      if (key !== 'Code' || name !== 'score' || flags !== 9 || descriptor !== '(I)I') continue;
      const end = 8 + payload.readUInt32BE(4);
      if (payload.readUInt16BE(2) !== 1 || payload.readUInt16BE(end) !== 0)
        throw Error('expected local 0 only and no exception handlers');
      return { maxStack: payload.readUInt16BE(0), code: payload.subarray(8, end) };
    }
  }
  throw Error('score(I)I missing');
}

export function method(build) {
  const m = mid.program();
  const i = m.declare('score', ['i32'], ['i32']);
  m.exportFunction('score', i);
  m.define(i, build);
  const p = m.finish();
  p.ir.apply(tk.std.verifySSA);
  p.ir.apply(verifyMid);
  return p;
}

export function importFixture(bytes) {
  const { code, maxStack } = fixtureCode(bytes);
  const ops = new Map([[0x60, 'i32.add'], [0x64, 'i32.sub'], [0x68, 'i32.mul']]);
  const leaders = new Set([0]), boundaries = new Set();
  const target = pc => pc + code.readInt16BE(pc + 1);
  for (let pc = 0; pc < code.length;) {
    boundaries.add(pc);
    const op = code[pc];
    if (op === 0x9c || op === 0xa7) {
      if (target(pc) <= pc) throw Error('only forward branches');
      leaders.add(target(pc));
      pc += 3;
      if (op === 0x9c) leaders.add(pc);
    } else if (op === 0x1a || op === 0xac || (op >= 2 && op <= 8) || ops.has(op)) pc++;
    else throw Error('unsupported opcode at ' + pc);
  }
  for (const pc of leaders) if (!boundaries.has(pc)) throw Error('bad leader ' + pc);
  const blocks = [...leaders].sort((a, b) => a - b);
  return method((b, x) => {
    const ctl = new MidControl(b), labels = new Map();
    function edge(pc, stack) {
      let label = labels.get(pc);
      if (!label) {
        label = ctl.label('pc' + pc + '_', stack.map(() => 'i32'));
        labels.set(pc, label);
      }
      if (label.params.length !== stack.length) throw Error('stack height mismatch at ' + pc);
      return label.block.to(...stack);
    }
    for (const [index, start] of blocks.entries()) {
      const stack = start === 0 ? [] : [...ctl.bind(labels.get(start))];
      const pop = () => {
        if (!stack.length) throw Error('stack underflow at ' + start);
        return stack.pop();
      };
      const end = blocks[index + 1] ?? code.length;
      let terminated = false;
      for (let pc = start; pc < end; pc++) {
        if (terminated) throw Error('trailing instruction at ' + pc);
        const op = code[pc];
        b.loc('Input.score@' + pc, 'opcode 0x' + op.toString(16));
        if (op === 0x1a) stack.push(x);
        else if (op >= 2 && op <= 8) stack.push(b['i32.const'](op - 3));
        else if (ops.has(op)) {
          const right = pop(), left = pop();
          stack.push(b[ops.get(op)](left, right));
        } else {
          if (op === 0xac) {
            b.ret(pop());
            if (stack.length) throw Error('fixture returns exactly one value');
          } else {
            if (op === 0x9c) {
              const cond = b['i32.ge_s'](pop(), b['i32.const'](0));
              b.br(cond, edge(target(pc), stack), edge(pc + 3, stack));
            } else b.jump(edge(target(pc), stack));
            pc += 2;
          }
          terminated = true;
        }
        if (stack.length > maxStack) throw Error('max_stack exceeded');
      }
      if (!terminated) b.jump(edge(end, stack));
    }
  });
}

// Emit a fresh class from Mid alone. One static (I)I function, integer expressions,
// a signed comparison immediately consumed by br and single-valued jumps.
const u2 = n => {
  if (!Number.isInteger(n) || n < 0 || n > 65535) throw Error('outside u2: ' + n);
  return [n >>> 8, n & 255];
};
const u4 = n => [...u2(n >>> 16), ...u2(n & 65535)];
const text = name => [1, ...u2(name.length), ...Buffer.from(name, 'ascii')]; // fixture names
const attribute = (name, payload) => [...u2(name), ...u4(payload.length), ...payload];

export function emit(program, className) {
  if (!/^[A-Za-z]+$/.test(className)) throw Error('expected an ASCII class name');
  const [fn] = program.ir.fns;
  const code = [], labels = new Map(), patches = [], frames = [];
  const arith = new Map([['i32.add', 0x60], ['i32.sub', 0x64], ['i32.mul', 0x68]]);
  let height = 0, maxStack = 0, maxLocals = 1;
  function emitOp(delta, ...bytes) {
    code.push(...bytes);
    height += delta;
    if (height < 0) throw Error('negative emitted stack height');
    maxStack = Math.max(maxStack, height);
  }
  function branch(opcode, block, consumed) {
    patches.push([code.length, block]);
    emitOp(-consumed, opcode, 0, 0);
  }
  function firstAndOnlyUse(block) {
    if (block.terminator.kind !== 'ret') return false;
    let v = block.terminator.arg(0);
    while (arith.has(v.kind) && v.uses.length === 1) v = v.arg(0);
    return v === block.params[0] && v.uses.length === 1;
  }
  function expression(v, block, onStack = false) {
    if (v === fn.params[0]) return emitOp(1, 0x1a); // iload_0
    if (v === block.params[0]) {
      if (!onStack) emitOp(1, 0x1b); // iload_1
      return;
    }
    if (v.kind === 'i32.const' && v.attrs.value >= -1 && v.attrs.value <= 5)
      return emitOp(1, 3 + v.attrs.value);
    if (!arith.has(v.kind)) throw Error('unsupported expression ' + v.kind);
    expression(v.arg(0), block, onStack);
    expression(v.arg(1), block);
    emitOp(-1, arith.get(v.kind));
  }
  // Tree scheduling is valid for the pure, nontrapping arithmetic of these methods.
  // Keep a single-use incoming word on the stack if it is consumed first.
  for (const block of fn.blocks) {
    labels.set(block, code.length);
    height = block.params.length;
    if (height > 1) throw Error('only one value may cross a jump');
    if (block !== fn.entry) frames.push([code.length, height]);
    const keep = height === 1 && firstAndOnlyUse(block);
    if (height && !keep) {
      maxLocals = 2;
      emitOp(-1, 0x3c); // istore_1
    }
    const t = block.terminator;
    if (t.kind === 'ret') {
      expression(t.arg(0), block, keep);
      emitOp(-1, 0xac);
    } else if (t.kind === 'jump') {
      const [edge] = t.edges;
      for (const v of edge.args) expression(v, block);
      branch(0xa7, edge.block, 0);
    } else if (t.kind === 'br') {
      const [yes, no] = t.edges;
      const cond = t.arg(0);
      if (cond.kind !== 'i32.ge_s' || yes.args.length || no.args.length) throw Error('unsupported branch');
      expression(cond.arg(0), block);
      expression(cond.arg(1), block);
      branch(0xa2, yes.block, 2); // if_icmpge
      branch(0xa7, no.block, 0);
    } else throw Error('unsupported terminator ' + t.kind);
  }
  for (const [pc, dst] of patches) {
    const delta = labels.get(dst) - pc;
    if (!Number.isInteger(delta) || delta < -32768 || delta > 32767) throw Error('branch outside s16');
    [code[pc + 1], code[pc + 2]] = u2(delta & 65535);
  }
  let previous = -1;
  const table = u2(frames.length);
  for (const [pc, depth] of frames) {
    table.push(255, ...u2(pc - previous - 1), ...u2(1), 1, ...u2(depth), ...Array(depth).fill(1));
    previous = pc;
  }
  const body = [...u2(maxStack), ...u2(maxLocals), ...u4(code.length), ...code, ...u2(0),
    ...u2(1), ...attribute(8, table)];
  const pool = [text(className), [7, ...u2(1)], text('java/lang/Object'), [7, ...u2(3)],
    text('score'), text('(I)I'), text('Code'), text('StackMapTable')];
  const bytes = Buffer.from([
    ...u4(0xcafebabe), ...u2(0), ...u2(65), ...u2(pool.length + 1), ...pool.flat(),
    ...u2(0x21), ...u2(2), ...u2(4), ...u2(0), ...u2(0), ...u2(1),
    ...u2(9), ...u2(5), ...u2(6), ...u2(1), ...attribute(7, body), ...u2(0),
  ]);
  return { bytes, maxStack, maxLocals, frames, codeLength: code.length };
}

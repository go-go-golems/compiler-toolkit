// lib/ssa.js — translate straight-line WebAssembly code to SSA by running the operand stack on names instead of
// values (Chapter 2, §2.4). It prints Mid's notation, and for code without branches it produces the same text as
// compiler-toolkit's own translator (checks/02-bench.js compares them). Loops and branches need block parameters;
// the toolkit handles those, and this file refuses them.
//
//   const { toSSA } = require('book:lib/ssa');
//   toSSA(module, funcIndex) → { lines, steps: [{ pc, op, stack, locals, emitted }] }
const BIN = new Set(['i32.add', 'i32.sub', 'i32.mul', 'i32.and', 'i32.or', 'i32.xor', 'i32.shl', 'i32.shr_s', 'i32.shr_u', 'i32.rotl', 'i32.rotr',
  'i32.eq', 'i32.ne', 'i32.lt_s', 'i32.lt_u', 'i32.gt_s', 'i32.gt_u', 'i32.le_s', 'i32.le_u', 'i32.ge_s', 'i32.ge_u', 'i32.div_s', 'i32.div_u', 'i32.rem_s', 'i32.rem_u']);
const UN = new Set(['i32.eqz', 'i32.clz', 'i32.ctz', 'i32.popcnt']);

function toSSA(mod, index = mod.imports.length) {
  const f = mod.funcs[index - mod.imports.length], ty = mod.types[f.type];
  const nparams = ty.params.length;
  let next = nparams;
  const locals = [...ty.params.map((_, i) => `%${i}`), ...f.locals.map(() => null)];   // null: not yet given a value
  const stack = [], lines = [], steps = [];
  const fresh = () => `%${next++}`;
  const emit = (text) => { lines.push(text); };
  const localName = (i) => { if (locals[i] === null) { const v = fresh(); emit(`${v} = i32.const 0`); locals[i] = v; } return locals[i]; };
  f.code.forEach((ins, pc) => {
    const op = ins.op;
    if (op === 'local.get') stack.push(localName(ins.imm));
    else if (op === 'local.set') locals[ins.imm] = stack.pop();
    else if (op === 'local.tee') locals[ins.imm] = stack[stack.length - 1];
    else if (op === 'i32.const') { const v = fresh(); emit(`${v} = i32.const ${ins.imm}`); stack.push(v); }
    else if (BIN.has(op)) { const b = stack.pop(), a = stack.pop(), v = fresh(); emit(`${v} = ${op} ${a}, ${b}`); stack.push(v); }
    else if (UN.has(op)) { const a = stack.pop(), v = fresh(); emit(`${v} = ${op} ${a}`); stack.push(v); }
    else if (op === 'select') { const c = stack.pop(), b = stack.pop(), a = stack.pop(), v = fresh(); emit(`${v} = select ${a}, ${b}, ${c}`); stack.push(v); }
    else if (op === 'drop') stack.pop();
    else if (op === 'nop') {}
    else if (op === 'end' && pc === f.code.length - 1) emit(ty.results.length ? `ret ${stack.pop()}` : 'ret');
    else throw new Error(`${op}: lib/ssa.js translates straight-line code only; branches need block parameters (§2.3)`);
    steps.push({ pc, op: ins.imm !== undefined ? `${op} ${ins.imm}` : op, stack: stack.slice(), locals: locals.slice(), emitted: lines.length });
  });
  return { lines, steps, nparams };
}

// The text the toolkit prints for a function: a header, one block named entry, the lines indented.
const midText = (r) => `fn f0(${[...Array(r.nparams).keys()].map((i) => `%${i}`).join(', ')}) {\n  entry:\n${r.lines.map((l) => `    ${l}`).join('\n')}\n}`;

module.exports = { toSSA, midText };

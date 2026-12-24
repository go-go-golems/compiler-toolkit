// machine-c.ts: the same interpreters as C text, for compilers that have computed goto. The meanings are read in one more
// way: a value is the name of a C variable, and each instruction is one statement.
import { words } from '../../../../../../packages/meaning/src/words.ts';
import type { ValType } from '../../../../../../packages/meaning/src/words.ts';
import { meaningOf } from '../../../../../../packages/meaning/src/means.ts';
import type { Field, Form, Machine } from '../../../../../../packages/meaning/src/code.ts';

const C: Record<ValType, string> = { i32: 'int32_t', i64: 'int64_t', f32: 'float', f64: 'double' };
const U: Record<string, string> = { i32: 'uint32_t', i64: 'uint64_t' };
const INFIX: Record<string, string> = { add: '+', sub: '-', mul: '*', and: '&', or: '|', xor: '^' };
const TEST: Record<string, string> = { eq: '==', ne: '!=', lt: '<', gt: '>', le: '<=', ge: '>=' };

/** meanings on C: `out` gets the statements */
export function onC(out: string[], fresh: () => string) {
  const types = new Map<string, ValType>();
  const say = (type: ValType, text: string): string => {
    const name = fresh();
    out.push(`${C[type]} ${name} = ${text};`);
    types.set(name, type);
    return name;
  };
  const m = words<string>({
    const: (type, n) => say(type, type === 'i64' ? `(int64_t)${BigInt.asUintN(64, BigInt(n))}ull` : `(int32_t)${Number(n) >>> 0}u`),
    op(name, [x, y]) {
      const t = name.slice(0, 3) as 'i32' | 'i64', op = name.slice(4), u = U[t], bits = t === 'i32' ? 31 : 63;
      if (INFIX[op]) return say(t, `(${C[t]})((${u})${x} ${INFIX[op]} (${u})${y})`);
      const test = /^(eq|ne|lt|gt|le|ge)(_[su])?$/.exec(op);
      if (test) return say('i32', `(${test[2] === '_u' ? u : C[t]})${x} ${TEST[test[1]]} (${test[2] === '_u' ? u : C[t]})${y}`);
      switch (op) {
        case 'eqz': return say('i32', `${x} == 0`);
        case 'shl': return say(t, `(${C[t]})((${u})${x} << (${y} & ${bits}))`);
        case 'shr_s': return say(t, `${x} >> (${y} & ${bits})`);
        case 'shr_u': return say(t, `(${C[t]})((${u})${x} >> (${y} & ${bits}))`);
        case 'div_s': case 'rem_s':
          out.push(`if (${y} == 0) TRAP();`);
          if (op === 'div_s') out.push(`if (${y} == -1 && ${x} == (${C[t]})((${u})1 << ${bits})) TRAP();`);
          return say(t, op === 'div_s' ? `${x} / ${y}` : `${y} == -1 ? 0 : ${x} % ${y}`);
        case 'div_u': case 'rem_u':
          out.push(`if (${y} == 0) TRAP();`);
          return say(t, `(${C[t]})((${u})${x} ${op === 'div_u' ? '/' : '%'} (${u})${y})`);
        case 'wrap_i64': return say('i32', `(int32_t)${x}`);
        case 'extend_i32_s': return say('i64', `(int64_t)${x}`);
        case 'extend_i32_u': return say('i64', `(int64_t)(uint32_t)${x}`);
        case 'extend8_s': return say(t, `(${C[t]})(int8_t)${x}`);
        case 'extend16_s': return say(t, `(${C[t]})(int16_t)${x}`);
      }
      throw new Error(`no C for ${name}`);
    },
    select: (c, a, b) => say(types.get(a) ?? 'i32', `${c} ? ${a} : ${b}`),
    trapIf: c => void out.push(`if (${c}) TRAP();`),
    typeOf: v => types.get(v) ?? 'i32',
  });
  return { m, note: (v: string, t: ValType) => (types.set(v, t), v) };
}

export type CStyle = { decode: 'each' | 'ahead'; next: 'shared' | 'own' | 'direct' | 'tail' };

/**
 * One interpreter: `int32_t NAME(const uint8_t *code, int32_t *r)`. `each` reads the packed bytes; `ahead` reads cells
 * (as wide as a pointer), made by `NAME_decode`. With `own`, a handler ends in `goto *labels[opcode]`; with `direct`
 * the cell of the opcode holds the label's address itself: `goto *cell`.
 */
export function interpreterInC(machine: Machine, name: string, { decode, next }: CStyle): string {
  const ahead = decode === 'ahead', { forms } = machine, out: string[] = [];
  let n = 0;
  const fresh = () => `t${n++}`, id = (f: Form) => `do_${f.number}`;
  const cellAt = (f: Form, g: Field) => 1 + f.fields.indexOf(g); // one cell per field
  const isRegister = (g: Field) => g.role === 'to' || g.role === 'from';
  const field = (f: Form, g: Field): string =>
    ahead ? `pc[${cellAt(f, g)}]` : isRegister(g) ? `pc[${g.packed}]` : `WORD(pc + ${g.packed})`;
  // ahead of time a register is the address of its slot
  const slot = (f: Form, g: Field): string => (ahead ? `*(${C[g.type]} *)${field(f, g)}` : machine.slot === 8 ? `*(${C[g.type]} *)(r + 2 * ${field(f, g)})` : `r[${field(f, g)}]`);
  const size = (f: Form) => (ahead ? 1 + f.fields.length : f.packed);
  const go = (to: string): string => next === 'tail' ? `{ pc = ${to}; TAIL return ((${name}_handler)*pc)(pc, r); }` : next === 'shared' ? `{ pc = ${to}; continue; }` : next === 'own' ? `{ pc = ${to}; goto *labels[*pc]; }` : `{ pc = ${to}; goto *(void *)*pc; }`;
  const jumped = (f: Form, g: Field) => (ahead ? `(const cell *)${field(f, g)}` : `pc + ${field(f, g)}`);

  const pcType = ahead ? 'const cell *' : 'const uint8_t *', tail = next === 'tail';
  if (tail) out.push(`typedef int32_t (*${name}_handler)(${pcType}pc, int32_t *r);`, ...forms.map(f => `static int32_t ${name}_${f.number}(${pcType}pc, int32_t *r);`),
    `static const ${name}_handler ${name}_labels[] = { ${forms.map(f => `${name}_${f.number}`).join(', ')} };`);
  if (!tail) out.push(`__attribute__((noinline)) int32_t ${name}(${pcType}pc, int32_t *r) {`);
  if (next === 'own' || next === 'direct') out.push(`  static const void *const labels[] = { ${forms.map(f => `&&${id(f)}`).join(', ')} };`);
  if (next === 'direct') out.push(`  if (!pc) return (int32_t)(intptr_t)(${name}_labels = labels, 0);`);
  if (!tail) out.push(next === 'shared' ? `  for (;;) switch (*pc) {` : `  ${go('pc')}`);
  for (const f of forms) {
    const lines: string[] = [], { m, note } = onC(lines, fresh), by = (role: Field['role']) => f.fields.filter(g => g.role === role);
    const [to] = by('to'), from = by('from'), [target] = by('target'), constants = by('attr');
    const read = (g: Field): string => { const v = fresh(); lines.push(`${C[g.type]} ${v} = ${isRegister(g) ? slot(f, g) : `(${C[g.type]})${field(f, g)}`};`); return note(v, g.type); };
    const following = `pc + ${size(f)}`;
    if (f.op) {
      const o = meaningOf(f.op)!, args = from.map(read), near = constants.filter(g => g.name[0] === '#').map(read);
      const attrs = Object.fromEntries(constants.filter(g => g.name[0] !== '#').map(g => [g.name, read(g)]));
      const r = o.means(m, [...args, ...near], attrs) as string | number | bigint, x = typeof r === 'string' ? r : (m as any)[o.gives].const(r);
      if (f.branch) lines.push(`if (${x}) ${go(following)}`, go(jumped(f, target)));
      else lines.push(`${slot(f, to)} = ${x};`, go(following));
    } else if (f.name === 'jump') lines.push(go(jumped(f, target)));
    else if (f.name === 'jump/z') lines.push(`if (${slot(f, from[0])}) ${go(following)}`, go(jumped(f, target)));
    else if (f.name === 'jump/is') lines.push(`if (${slot(f, from[0])} != (int32_t)${field(f, constants[0])}) ${go(following)}`, go(jumped(f, target)));
    else if (f.name === 'ret') lines.push(`return ${slot(f, from[0])};`);
    else if (f.name === 'trap') lines.push('TRAP();');
    else lines.push(`${slot(f, to)} = ${slot(f, from[0])};`, go(following));
    out.push(tail ? `static int32_t ${name}_${f.number}(${pcType}pc, int32_t *r) { // ${f.name}` : `  ${next === 'shared' ? `case ${f.number}:` : `${id(f)}:`} { // ${f.name}`, ...lines.map(l => `    ${l}`), '  }');
  }
  if (tail) out.push(`__attribute__((noinline)) int32_t ${name}(${pcType}pc, int32_t *r) { return ((${name}_handler)*pc)(pc, r); }`);
  else out.push(next === 'shared' ? '  }' : '  __builtin_unreachable();', '}');
  if (next === 'direct') out.unshift(`static const void *const *${name}_labels;`);
  if (!ahead) return out.join('\n');

  // the loader: where each instruction goes, and then its cells
  out.push(`void ${name}_decode(const uint8_t *code, int size, cell *to, int32_t *r, cell **map) {`, '  cell *w = to;');
  if (next === 'direct') out.push(`  ${name}(0, 0);`);
  const each = (body: (f: Form) => string) => {
    out.push('  for (int at = 0; at < size; ) switch (code[at]) {');
    for (const f of forms) out.push(`  case ${f.number}: ${body(f)} at += ${f.packed}; w += ${size(f)}; break;`);
    out.push('  }');
  };
  each(() => 'map[at / 4] = w;');
  out.push('  w = to;');
  each(f => [
    `w[0] = ${next === 'direct' || tail ? `(cell)${name}_labels[${f.number}]` : f.number};`,
    ...f.fields.map(g => `w[${cellAt(f, g)}] = ${isRegister(g) ? `(cell)(r + ${machine.slot / 4} * code[at + ${g.packed}])` : g.role === 'target' ? `(cell)map[(at + WORD(code + at + ${g.packed})) / 4]` : `WORD(code + at + ${g.packed})`};`),
  ].join(' '));
  out.push('}');
  return out.join('\n');
}

export const PRELUDE = `#include <stdint.h>
typedef intptr_t cell;
#ifdef __clang__
#define TAIL __attribute__((musttail))
#else
#define TAIL
#endif
#define WORD(p) (*(const int32_t *)(p))
#ifndef TRAP
#define TRAP() __builtin_trap()
#endif
`;

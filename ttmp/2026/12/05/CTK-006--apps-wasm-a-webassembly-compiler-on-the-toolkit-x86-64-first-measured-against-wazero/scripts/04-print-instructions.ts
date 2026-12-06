// 04-print-instructions.ts — print the decoded instructions of one function of a .wasm, indented by nesting depth,
// for the phase reports (the CLI prints the IR, not the instructions).
// usage: node --conditions=ctk-source <this> <module.wasm> <function index>
import { readFileSync } from 'node:fs';
import { decode } from '../../../../../../apps/wasm/src/binary.ts';

const [file, idx = '0'] = process.argv.slice(2);
const m = decode(new Uint8Array(readFileSync(file)));
const f = (m as any).codes?.[Number(idx)] ?? (m as any).funcs?.[Number(idx)];
const body = f.body ?? f.code ?? f.instrs;
let depth = 1;
for (const ins of body) {
  if (ins.op === 'end' || ins.op === 'else') depth--;
  const imm = [ins.x, ins.y, ins.labels && `[${ins.labels}]`, ins.value, ins.offset ? `offset=${ins.offset}` : undefined, ins.align !== undefined ? `align=${2 ** ins.align}` : undefined]
    .filter(v => v !== undefined && v !== '')
    .join(' ');
  console.log('  '.repeat(Math.max(depth, 0)) + ins.op + (imm ? ' ' + imm : ''));
  if (['block', 'loop', 'if', 'else'].includes(ins.op)) depth++;
}

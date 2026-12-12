// v8c-11-instr-mix.mjs DIR PROGRAM UNITS SYMBOL [VECTOR] — what the instructions of one compiled function do per unit of
// work: callgrind's per-instruction counts (valgrind --tool=callgrind --dump-instr=yes --compress-pos=no
// --compress-strings=no, into DIR/PROGRAM.instr.callgrind) joined with the function's assembler text (DIR/PROGRAM.s, the
// k-th instruction of the symbol in the text is the k-th of objdump's disassembly of DIR/PROGRAM.so). Prints the
// instructions executed per unit by class: loads of inline-cache entries (an address made from the feedback vector's
// constant VECTOR, `mov eax, VECTOR`), the root stack's traffic (__ctkw_ctx), other loads and stores, compares and
// branches, calls, and the rest; and the hottest blocks (assembler labels) with their text.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const [dir, prog, units, sym, vector] = process.argv.slice(2);
const so = `${dir}/${prog}.so`;
// objdump: the symbol's instructions, addresses in the file
const dis = execFileSync('objdump', ['-d', '--no-show-raw-insn', '-M', 'intel', `--disassemble=${sym}`, so], { encoding: 'utf8', maxBuffer: 1 << 28 })
  .split('\n').map(l => l.match(/^\s+([0-9a-f]+):\s+(.*)$/)).filter(Boolean).map(m => ({ addr: parseInt(m[1], 16), text: m[2].trim() }))
  // the assembler's alignment padding (.p2align) is not in the text
  .filter(d => !/^(data16 |cs )*nop\b/.test(d.text));
// the assembler text: the symbol's instructions and the label each is under
const lines = readFileSync(`${dir}/${prog}.s`, 'utf8').split('\n');
let at = lines.findIndex(l => l === `${sym}:`);
const asm = [];
let label = sym;
for (let i = at + 1; i < lines.length; i++) {
  const l = lines[i];
  if (/^\S.*:$/.test(l) && !l.startsWith(".L")) break;
  if (/^\.L.*:$/.test(l)) { label = l.slice(0, -1); continue; }
  if (/^\s+\./.test(l) || !l.trim()) continue;
  asm.push({ text: l.trim(), label });
}
if (asm.length !== dis.length) console.error(`warning: ${asm.length} instructions in the text, ${dis.length} disassembled`);
// callgrind: Ir per instruction address of the symbol (a line after calls= is the call's inclusive cost: skipped)
const cg = readFileSync(`${dir}/${prog}.instr.callgrind`, 'utf8').split('\n');
const ir = new Map();
let inFn = false, skip = false;
for (const l of cg) {
  if (l.startsWith('fn=')) { inFn = l.slice(3).includes(sym); continue; }
  if (!inFn) continue;
  if (l.startsWith('calls=')) { skip = true; continue; }
  const m = l.match(/^0x([0-9a-f]+) \d+ (\d+)/);
  if (!m) continue;
  if (skip) { skip = false; continue; }
  ir.set(parseInt(m[1], 16), (ir.get(parseInt(m[1], 16)) ?? 0) + Number(m[2]));
}
const n = Number(units);
const classes = new Map();
const add = (k, x) => classes.set(k, (classes.get(k) ?? 0) + x);
const blocks = new Map();
let vecConst = false;
const mnems = new Map();
let total = 0;
dis.forEach((d, k) => {
  const x = ir.get(d.addr) ?? 0;
  total += x;
  const t = asm[k]?.text ?? d.text;
  const lab = asm[k]?.label ?? '?';
  const b = blocks.get(lab) ?? { ir: 0, first: x, text: [] };
  b.ir += x; b.text.push(t); blocks.set(lab, b);
  let c;
  if (vector && new RegExp(`^mov e\\w+, ${vector}$`).test(t)) { c = 'inline-cache entry: the vector address'; vecConst = true; }
  else if (vecConst && /^mov \w+, QWORD PTR \[r15 \+ \w+ \+ \d+\]$/.test(t)) { c = 'inline-cache entry: a word loaded'; vecConst = false; }
  else if (/__ctkw_ctx/.test(t)) c = 'root stack and context (__ctkw_ctx)';
  else if (/\[rsp/.test(t)) c = 'stack slots (spills and reloads, [rsp + k])';
  else if (/^call/.test(t)) c = 'call';
  else if (/^j/.test(t)) c = 'branch';
  else if (/^(cmp|test)/.test(t)) c = 'compare';
  else if (/^mov[a-z]* (\w+ PTR )?\[/.test(t)) c = 'store';
  else if (/PTR \[/.test(t)) c = 'load';
  else if (/^(set|movzx|cmov)/.test(t)) c = 'set, movzx, cmov';
  else if (/^(push|pop)/.test(t)) c = 'push, pop';
  else c = 'register arithmetic and moves';
  if (!/^mov e\w+, \d+$/.test(t)) vecConst = vecConst && false;
  add(c, x);
  const mn = t.split(/\s/)[0];
  mnems.set(mn, (mnems.get(mn) ?? 0) + x);
});
console.log(`mnemonics: ${[...mnems].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([m, x]) => `${m} ${(x / n).toFixed(1)}`).join(', ')}`);
console.log(`${prog} ${sym}: ${total} instructions executed, ${(total / n).toFixed(1)} per unit (${n} units)`);
for (const [k, x] of [...classes].sort((a, b) => b[1] - a[1])) console.log(`  ${(x / n).toFixed(1).padStart(8)}  ${k}`);
// the blocks of the inline caches' sequences (ics.ts): those that read an entry (the vector's address) and those that
// read or write the field at the handler's offset (`shr …, 8` of the handler, then its Double bit, `and …, 32`)
if (vector) {
  let icIr = 0;
  for (const b of blocks.values()) {
    const t = b.text.join('; ');
    if (new RegExp(`, ${vector}(;|$)`).test(t) || (/shr e\w+, 8/.test(t) && /and \w+, 32/.test(t))) icIr += b.ir;
  }
  console.log(`  in the inline caches' blocks (an entry read, or the field at the handler's offset): ${(icIr / n).toFixed(1)} per unit, ${(100 * icIr / total).toFixed(1)}%`);
}
console.log('hottest blocks (instructions per unit; executions per unit; text):');
for (const [lab, b] of [...blocks].sort((a, b) => b[1].ir - a[1].ir).slice(0, Number(process.env.TOP ?? 12)))
  console.log(`  ${(b.ir / n).toFixed(1).padStart(7)} ${(b.first / n).toFixed(2).padStart(6)}x ${lab}: ${b.text.join('; ')}`);

// 07-hot-loops.ts — instruction counts of the innermost loops of emitted x86-64 assembler (our `.s` files), so that a
// change's effect on the hot loops is recorded independently of timing noise.
//
// Blocks are cut at labels and after branches; loops are tk.std.loops' natural loops of that graph per function, and
// an innermost loop contains no other loop's header. For each: instructions between the label and the back branch (inclusive), memory accesses of linear
// memory (`[r15 + …]`), stack accesses (`[rsp …]`), bounds checks (a `ja …trap5`, or a merged check's `ja …_cold`), register
// moves (`mov r, r` / `movaps`), and `lea`s. Out-of-line slow paths (labels ending in `_cold`, such as the exact
// tests of a merged check) and trap stubs are not counted.
//
//   node ttmp/.../scripts/07-hot-loops.ts apps/wasm/bench/out/ours/*.s            one line per innermost loop
//   node ttmp/.../scripts/07-hot-loops.ts --min 8 DIR_A DIR_B                     two builds side by side (same file names)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { tk } from '@go-go-golems/compiler-toolkit';

interface LoopStat {
  fn: string;
  label: string;
  instrs: number;
  mem: number;
  stack: number;
  checks: number;
  moves: number;
  lea: number;
  pos: number;
}

const GPR = /^(r[a-z0-9]+|e[a-z]{2}|xmm\d+)$/;

interface AsmBlock {
  label: string;
  lines: string[];
  succ: AsmBlock[];
  targets: string[];
  falls: boolean;
}

/** the innermost natural loops of each function of an assembler file (blocks from labels and branches; tk.std.loops) */
export function loopsOf(text: string): LoopStat[] {
  const out: LoopStat[] = [];
  const fns: { name: string; blocks: AsmBlock[] }[] = [];
  let cur: AsmBlock | null = null;
  const newBlock = (label: string) => {
    const b: AsmBlock = { label, lines: [], succ: [], targets: [], falls: true };
    if (cur) cur.falls = cur.falls && true;
    fns[fns.length - 1]?.blocks.push(b);
    cur = b;
    return b;
  };
  let anon = 0;
  // out-of-line slow paths (labels ending in _cold, up to the next label of the function's own) are not counted
  let cold = false;
  for (const raw of text.split('\n')) {
    const m = /^([.\w]+):/.exec(raw);
    if (m) {
      if (!m[1].startsWith('.L')) {
        fns.push({ name: m[1], blocks: [] });
        cur = null;
      }
      cold = m[1].endsWith('_cold') || (cold && m[1].startsWith('.Lx'));
      if (cold) {
        cur = null;
        continue;
      }
      if (fns.length) newBlock(m[1]);
      continue;
    }
    const t = raw.trim();
    if (!t || t.startsWith('.') || !cur || !fns.length) continue;
    const c: AsmBlock = cur;
    c.lines.push(t);
    const br = /^(j[a-z]+)\s+(\.L\w+)$/.exec(t);
    if (br) c.targets.push(br[2]);
    if (br || t === 'ret' || t === 'ud2' || t.startsWith('jmp ')) {
      c.falls = !(t.startsWith('jmp') || t === 'ret' || t === 'ud2');
      newBlock(`.anon${anon++}`);
    }
  }
  for (const f of fns) {
    const blocks = f.blocks.filter(b => b.lines.length || b.label.startsWith('.L') || b === f.blocks[0]);
    const byLabel = new Map(blocks.map(b => [b.label, b]));
    blocks.forEach((b, i) => {
      if (b.falls && blocks[i + 1]) b.succ.push(blocks[i + 1]);
      for (const l of b.targets) if (byLabel.has(l)) b.succ.push(byLabel.get(l)!);
    });
    if (!blocks.length) continue;
    const ls = tk.std.loops(tk.view.graph({ nodes: blocks, succ: (b: AsmBlock) => b.succ, entry: blocks[0] }));
    for (const l of ls.all) {
      if (ls.all.some(o => o !== l && o.body.length < l.body.length && l.body.includes(o.header))) continue;
      const s: LoopStat = { fn: f.name, label: l.header.label, pos: blocks.indexOf(l.header), instrs: 0, mem: 0, stack: 0, checks: 0, moves: 0, lea: 0 };
      for (const b of l.body)
        for (const t of b.lines) {
          s.instrs++;
          if (t.includes('[r15 ')) s.mem++;
          if (t.includes('[rsp')) s.stack++;
          if (/^ja \S+_(trap5|cold)$/.test(t)) s.checks++;
          const mv = /^(mov|movaps)\s+(\S+),\s+(\S+)$/.exec(t);
          if (mv && GPR.test(mv[2]) && GPR.test(mv[3])) s.moves++;
          if (t.startsWith('lea ')) s.lea++;
        }
      out.push(s);
    }
  }
  return out.sort((a, b) => (a.fn === b.fn ? a.pos - b.pos : a.fn < b.fn ? -1 : 1));
}

const fmt = (s: LoopStat) => `${s.instrs} instrs (mem ${s.mem}, stack ${s.stack}, checks ${s.checks}, moves ${s.moves}, lea ${s.lea})`;

const argv = process.argv.slice(2);
const min = argv.includes('--min') ? Number(argv[argv.indexOf('--min') + 1]) : 0;
const paths = argv.filter((a, i) => a !== '--min' && argv[i - 1] !== '--min');
const filesOf = (p: string) => (statSync(p).isDirectory() ? readdirSync(p).filter(f => f.endsWith('.s')).sort().map(f => join(p, f)) : [p]);
if (paths.length === 2 && statSync(paths[0]).isDirectory() && statSync(paths[1]).isDirectory()) {
  for (const f of filesOf(paths[0])) {
    const a = loopsOf(readFileSync(f, 'utf8')).filter(s => s.instrs >= min);
    let b: LoopStat[] = [];
    try {
      b = loopsOf(readFileSync(join(paths[1], basename(f)), 'utf8')).filter(s => s.instrs >= min);
    } catch {}
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++)
      console.log(`${basename(f, '.s').padEnd(13)} ${(a[i] ? `${a[i].fn} ${fmt(a[i])}` : '-').padEnd(70)} | ${b[i] ? fmt(b[i]) : '-'}`);
  }
} else
  for (const p of paths)
    for (const f of filesOf(p))
      for (const s of loopsOf(readFileSync(f, 'utf8')).filter(s => s.instrs >= min))
        console.log(`${basename(f, '.s').padEnd(13)} ${s.fn} ${s.label} ${fmt(s)}`);

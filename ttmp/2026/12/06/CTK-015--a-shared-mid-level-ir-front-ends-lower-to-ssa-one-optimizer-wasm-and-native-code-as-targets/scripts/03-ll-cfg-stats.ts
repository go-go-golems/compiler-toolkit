// 03-ll-cfg-stats.ts — CTK-015 spike: the control-flow graphs of C functions (LLVM IR at -O0, from 02-c-to-ll.sh), as a
// structurizer from a CFG to Wasm would meet them.
//
//   node --conditions=ctk-source 03-ll-cfg-stats.ts FILE.ll… [--top N]
//
// For each function: blocks, edges, natural loops (tk.std.loops), whether the graph is reducible (every retreating
// edge of a depth-first walk goes to a block that dominates its source: tk.std.depthFirst and tk.std.dominators), the
// retreating edges that are not back edges, `switch` and `indirectbr` terminators, and calls of setjmp. A summary per
// file and over all files, then the largest functions and every irreducible one.
//
// The CFG is read from the text: a block starts at a label line (`name:`) or at the function's first line, and its
// successors are the `label %x` operands of its terminator (br, switch, indirectbr, invoke, callbr). Unreachable
// blocks (not reached from the entry) are dropped. Read-only.

import { readFileSync } from 'node:fs';
import { tk } from '@go-go-golems/compiler-toolkit';

const args = process.argv.slice(2);
let top = 15;
const files: string[] = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--top') top = Number(args[++i]);
  else files.push(args[i]);
}

interface Fn {
  file: string;
  name: string;
  blocks: number;
  edges: number;
  loops: number;
  maxDepth: number;
  reducible: boolean;
  badEdges: number;
  switches: number;
  indirectbr: number;
  setjmp: number;
  /** irreducible functions: the strongly connected regions that have more than one entry, as [blocks, entries], and
   * the targets of the retreating edges that are not back edges */
  regions: [number, number, number][];
  badTargets: string[];
}

function parse(file: string): Fn[] {
  const text = readFileSync(file, 'utf8');
  const out: Fn[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^define [^@]*@("?[^"(]+"?)\(/.exec(lines[i]);
    if (!m) continue;
    const name = m[1].replace(/"/g, '');
    const order: string[] = [];
    const succ = new Map<string, string[]>();
    let cur = '%entry';
    order.push(cur);
    succ.set(cur, []);
    let term: string[] = [];
    let switches = 0,
      indirectbr = 0,
      setjmp = 0,
      inSwitch = false;
    for (i++; i < lines.length && lines[i] !== '}'; i++) {
      const l = lines[i];
      const lab = /^("?[^\s:"]+"?):/.exec(l);
      if (lab) {
        cur = '%' + lab[1].replace(/"/g, '');
        if (!succ.has(cur)) {
          order.push(cur);
          succ.set(cur, []);
        }
        continue;
      }
      const t = l.trim();
      if (/\bcall\b.*@_?setjmp\b|\bcall\b.*@sigsetjmp\b|\bcall\b.*@__sigsetjmp\b/.test(t)) setjmp++;
      const isTerm = /^(br |switch |indirectbr |invoke |callbr |ret\b|unreachable\b|resume )/.test(t) || /= (invoke|callbr) /.test(t);
      if (t.startsWith('switch ')) switches++;
      if (t.startsWith('indirectbr ')) indirectbr++;
      if (isTerm || inSwitch) {
        for (const x of t.matchAll(/label %("?[^\s,\]"]+"?)/g)) succ.get(cur)!.push('%' + x[1].replace(/"/g, ''));
        inSwitch = (t.startsWith('switch ') || inSwitch) && !t.endsWith(']');
      }
    }
    for (const [k, v] of succ) succ.set(k, v.map(s => (succ.has(s) ? s : (succ.set(s, []), order.push(s), s))));
    // the entry's label is implicit (%0 or %entry); its first label line, if any, starts the second block
    const all = { nodes: order, succ: (n: string) => succ.get(n) ?? [], entry: order[0] };
    const dfs = tk.std.depthFirst(all);
    const reach = new Set(dfs.postorder);
    const nodes = order.filter(n => reach.has(n));
    const g = { nodes, succ: (n: string) => succ.get(n)!.filter(s => reach.has(s)), entry: order[0] };
    const dom = tk.std.dominators(g);
    const ret = tk.std.depthFirst(g).retreating;
    const bad = ret.filter(e => !dom.dominates(e.to, e.from));
    const lp = tk.std.loops(g);
    const edges = nodes.reduce((s, n) => s + g.succ(n).length, 0);
    const regions: [number, number, number][] = [];
    if (bad.length) {
      // the SCCs (tk.std.scc) holding a bad edge's target; an entry is a block of the SCC with a predecessor outside it
      const preds = new Map<string, string[]>(nodes.map(n => [n, []]));
      for (const n of nodes) for (const t of g.succ(n)) preds.get(t)!.push(n);
      const sccs = tk.std.scc(g) as string[][];
      for (const c of sccs) {
        const inC = new Set(c);
        if (!bad.some(e => inC.has(e.to))) continue;
        const entries = c.filter(n => n === g.entry || preds.get(n)!.some(p => !inC.has(p)));
        // node splitting's cost: the blocks of the region that each entry reaches before another entry; keeping the
        // entry that reaches most, the others' parts are copied once (one copy per extra entry suffices when the
        // copies only lead back to the kept entry; a lower bound otherwise)
        const part = (e: string) => {
          const seen = new Set([e]);
          const work = [e];
          while (work.length) for (const t of g.succ(work.pop()!)) if (inC.has(t) && !seen.has(t) && !entries.includes(t)) (seen.add(t), work.push(t));
          return seen.size;
        };
        const parts = entries.map(part).sort((a, b) => b - a);
        regions.push([c.length, entries.length, parts.slice(1).reduce((a, b) => a + b, 0)]);
      }
    }
    out.push({
      file,
      name,
      blocks: nodes.length,
      edges,
      loops: lp.all.length,
      maxDepth: lp.all.reduce((s, l) => Math.max(s, l.depth), 0),
      reducible: bad.length === 0,
      badEdges: bad.length,
      switches,
      indirectbr,
      setjmp,
      regions,
      badTargets: [...new Set(bad.map(e => e.to))].slice(0, 8),
    });
  }
  return out;
}

const all: Fn[] = [];
for (const f of files) {
  const fns = parse(f);
  all.push(...fns);
  const irr = fns.filter(x => !x.reducible);
  const short = f.split('/').pop();
  console.log(
    `${short}: ${fns.length} functions, ${fns.reduce((s, x) => s + x.blocks, 0)} blocks, ${irr.length} irreducible` +
      `${irr.length ? ` (${irr.map(x => x.name).join(', ')})` : ''}, ${fns.filter(x => x.indirectbr).length} with indirectbr, ${fns.filter(x => x.setjmp).length} with setjmp`,
  );
}
const irr = all.filter(x => !x.reducible);
console.log(`\nall: ${all.length} functions, ${irr.length} irreducible (${((100 * irr.length) / Math.max(1, all.length)).toFixed(2)} %)`);
const show = (x: Fn) =>
  `  ${x.name.slice(0, 34).padEnd(34)} ${String(x.blocks).padStart(6)} ${String(x.edges).padStart(6)} ${String(x.loops).padStart(5)} ${String(x.maxDepth).padStart(5)} ${(x.reducible ? 'yes' : `no:${x.badEdges}`).padStart(7)} ${String(x.switches).padStart(4)} ${String(x.indirectbr).padStart(5)} ${String(x.setjmp).padStart(3)}  ${x.file.split('/').pop()}`;
console.log('\n  function                           blocks  edges loops depth reducib  sw  ibr  sj  file');
for (const x of [...all].sort((a, b) => b.blocks - a.blocks).slice(0, top)) console.log(show(x));
if (irr.length) {
  console.log('\nirreducible:');
  for (const x of irr) {
    console.log(show(x));
    console.log(`      multi-entry regions [blocks, entries, blocks copied by node splitting]: ${x.regions.map(r => `[${r[0]}, ${r[1]}, ${r[2]}]`).join(' ')}; targets: ${x.badTargets.join(' ')}`);
  }
}
const sj = all.filter(x => x.setjmp);
if (sj.length) {
  console.log('\nwith setjmp:');
  for (const x of sj) console.log(show(x));
}

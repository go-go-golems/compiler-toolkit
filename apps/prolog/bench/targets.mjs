// What each program costs to build, and which backends take it: npm run -s targets -w apps/prolog
import { createRequire } from 'node:module';
import { compile, optimize } from '../src/index.ts';
import { PROGRAMS } from './programs.mjs';
import { compileMid } from '@go-go-golems/ctk-backend';
import { compileRv32Mid } from '@go-go-golems/ctk-backend/rv32';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';

createRequire(import.meta.url)('@go-go-golems/ctk-logic-textbook/engines')(9);
for (const [name, { p, q }] of Object.entries(PROGRAMS)) {
  const r = Index.load(p, q), cl = r.clauses.map(c => ({ head: c.head, body: c.body }));
  let t = performance.now(); const c = compile(cl, r.goals); const t1 = performance.now() - t;
  t = performance.now(); optimize(c); const t2 = performance.now() - t, copy = () => ({ module: structuredClone(c.program.module), ir: c.program.ir.clone() });
  t = performance.now(); const w = wasmBinary({ ...c.program, ...copy() }); const t3 = performance.now() - t;
  const row = [name.padEnd(7), 'clauses', cl.length, 'functions', c.program.ir.fns.length, 'values', c.program.ir.fns.reduce((n, f) => n + f.size, 0), 'wasm bytes', w.length, `lower ${t1.toFixed(0)} opt ${t2.toFixed(0)} wasm ${t3.toFixed(0)} ms`];
  for (const target of ['x64', 'a64']) { const m = copy(); try { t = performance.now(); const { asm } = compileMid(m.module, m.ir, { target }); row.push(`${target} ${asm.split('\n').filter(l => /^\s+[a-z]/.test(l)).length} instructions ${(performance.now() - t).toFixed(0)} ms`); } catch (e) { row.push(target + ' ' + e.message.slice(0, 100)); } }
  { const m = copy(); t = performance.now(); const { assembled } = compileRv32Mid(m.module, m.ir); row.push(`rv32 ${assembled.bytes.length} bytes ${(performance.now() - t).toFixed(0)} ms`); }
  console.log(row.join(' '));
}

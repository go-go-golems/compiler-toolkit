import { build } from './solve.ts';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
const c = build('p(1). p(2).', process.argv[2] ?? 'G = p(X), G', { opt: true });
const rows = c.program.ir.fns.map(f => [f.name, f.size] as [string, number]).sort((a, b) => b[1] - a[1]);
console.log(rows.map(([n, s]) => `${String(s).padStart(5)} ${n}`).join('\n'), wasmBinary(c.program).length, 'bytes', rows.reduce((n, r) => n + r[1], 0), 'values');

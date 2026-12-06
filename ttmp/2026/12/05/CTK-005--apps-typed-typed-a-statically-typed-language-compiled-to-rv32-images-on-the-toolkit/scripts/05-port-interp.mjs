#!/usr/bin/env node
// 05-port-interp.mjs — one-time port of the reference RV32IMF interpreter (ds-js-os bench/host/rv32-interp.js, as the
// workbench vendors it) into apps/typed/src/backend/rv32-interp.ts: the classic script's body without its IIFE and
// without the profiling helpers, `run` and `Rv32Fault` exported. tsc's implicit-any errors are then fixed with
// 02-fix-implicit-any.mjs.
//
// usage: node 05-port-interp.mjs <rv32-interp.js> <out.ts>
import { readFileSync, writeFileSync } from 'node:fs';

const [from, to] = process.argv.slice(2);
const text = readFileSync(from, 'utf8');
const lines = text.split('\n');
const start = lines.findIndex(l => l.startsWith('const RETURN_TO_HOST'));
const end = lines.findIndex(l => l.startsWith('// Classify one instruction word'));
let body = lines.slice(start, end).join('\n');
body = body.replace('class Rv32Fault extends Error {}', 'export class Rv32Fault extends Error {}');
body = body.replace('function run(program, entry, args, memoryBytes, options = {}) {', 'export function run(program: any, entry: string, args: readonly number[], memoryBytes: Uint8Array, options: any = {}): any {');
const head = [
  '// rv32-interp.ts — the reference RV32IMF interpreter: RV32IM, RV32F (binary32 exact through BigInt, every rounding',
  "// mode, fcsr) and the F CSRs, with calling-convention checks at every internal call and return (sp 16-byte aligned,",
  '// ra the one the call pushed, sp, gp, tp and s0-s11 preserved). `ebreak` ends a run as a trap. Ported unchanged',
  "// (types added) from ds-js-os bench/host/rv32-interp.js as the compiler workbench vendors it; the ticket's script 05.",
  '',
];
writeFileSync(to, head.join('\n') + body.trimEnd() + '\n');

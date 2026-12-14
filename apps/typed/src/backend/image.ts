// image.ts — the RV32 image: every function's machine instructions laid out one after another (in the program's
// order), branches relaxed, encoded to words; the entry table; a listing (the disassembler's reading of the words);
// and runs of an image on the interpreter with the ilp32f placement of arguments and results.

import { decode, encodeOne, INVERT, isBranch, type MInsn } from './encode.ts';
import type { EmittedFn } from './emit.ts';
import { changedSavedF, placeCall, readResults, type CallSignature } from './ilp32f.ts';
import { run as interpret, Rv32Fault } from './rv32-interp.ts';
import type { RunResult } from '../eval.ts';

export interface Rv32Image {
  program: string;
  /** the code, little-endian words */
  code: Uint8Array;
  /** each function's first byte */
  entries: Record<string, number>;
  fns: Record<string, { sig: CallSignature; start: number; bytes: number; frame: number }>;
  order: string[];
  /** One entry per encoded word after branch relaxation, in inspected builds. */
  instructions?: { insn: MInsn; target?: number }[];
}

const size = (m: MInsn) => (m.op === 'label' ? 0 : 4);

/** A conditional branch reaches 4 KiB: one that does not becomes the inverted branch over a jump. */
export function relax(code: MInsn[]): MInsn[] {
  let cur = code,
    k = 0;
  for (;;) {
    const at = new Map<string, number>();
    let pc = 0;
    for (const m of cur) {
      if (m.op === 'label') at.set(m.name!, pc);
      pc += size(m);
    }
    pc = 0;
    let changed = false;
    const next: MInsn[] = [];
    for (const m of cur) {
      if (isBranch(m.op)) {
        const d = at.get(m.target!)! - pc;
        if (d < -4096 || d > 4094) {
          const over = `.R${k++}`;
          next.push({ ...m, op: INVERT[m.op], target: over }, { op: 'j', target: m.target, covers: m.covers }, { op: 'label', name: over });
          changed = true;
          pc += size(m);
          continue;
        }
      }
      next.push(m);
      pc += size(m);
    }
    cur = next;
    if (!changed) return cur;
  }
}

export function assemble(program: string, fns: readonly EmittedFn[], sigs: Record<string, CallSignature>): Rv32Image {
  const codes = fns.map(f => relax(f.code));
  const entries: Record<string, number> = {};
  const starts: number[] = [];
  let pc = 0;
  codes.forEach((c, i) => {
    entries[fns[i].name] = pc;
    starts.push(pc);
    for (const m of c) pc += size(m);
  });
  const bytes = new Uint8Array(pc);
  const view = new DataView(bytes.buffer);
  const instructions: Rv32Image['instructions'] = codes.some(c => c.some(m => m.covers || m.why)) ? [] : undefined;
  const info: Rv32Image['fns'] = {};
  codes.forEach((c, i) => {
    const at = new Map<string, number>();
    let p = starts[i];
    for (const m of c) {
      if (m.op === 'label') at.set(m.name!, p);
      p += size(m);
    }
    p = starts[i];
    for (const m of c) {
      if (m.op === 'label') continue;
      if (m.op === 'call') {
        const d = entries[m.callee!] - p;
        if (d < -(1 << 20) || d >= 1 << 20) throw new Error(`image: a call from ${fns[i].name} to ${m.callee} is out of reach`);
      }
      instructions?.push({ insn: m, target: m.callee ? entries[m.callee] : m.target ? at.get(m.target) : undefined });
      view.setUint32(p, encodeOne(m, p, at, entries) >>> 0, true);
      p += 4;
    }
    info[fns[i].name] = { sig: sigs[fns[i].name], start: starts[i], bytes: p - starts[i], frame: fns[i].frame };
  });
  return { program, instructions, code: bytes, entries, fns: info, order: fns.map(f => f.name) };
}

/** the image as assembly: each function's label, then each word's address, encoding and disassembly */
export function listing(img: Rv32Image, visit?: (line: number, pc: number, label?: string) => void): string {
  const view = new DataView(img.code.buffer, img.code.byteOffset, img.code.byteLength);
  const byStart = new Map(img.order.map(n => [img.entries[n], n]));
  const lines: string[] = [];
  for (let pc = 0; pc < img.code.length; pc += 4) {
    const name = byStart.get(pc);
    if (name !== undefined) {
      if (lines.length) lines.push('');
      visit?.(lines.length, pc, name);
      lines.push(`${name}:`);
    }
    visit?.(lines.length, pc);
    const w = view.getUint32(pc, true);
    let text = decode(w, pc).text;
    // calls and jumps: name the function a target starts
    text = text.replace(/0x([0-9a-f]+)$/, (m, h) => {
      const n = byStart.get(parseInt(h, 16));
      return n !== undefined && /^jal ra/.test(text) ? n : m;
    });
    lines.push(`  ${pc.toString(16).padStart(6, '0')}  ${w.toString(16).padStart(8, '0')}  ${text}`);
  }
  return lines.join('\n');
}

/**
 * Run `fname(args)` in the image over a copy of `memory`: arguments and results placed as ilp32f says, callee-saved
 * registers checked. A run that reaches `limit` instructions is `limit`; a fault of the convention is `fault`.
 */
export function runImage(
  img: Rv32Image,
  fname: string,
  args: readonly number[],
  memory: Uint8Array,
  opts: { limit?: number } = {},
): RunResult {
  const sig = img.fns[fname]?.sig;
  if (!sig) throw new Error(`the image of ${img.program} has no function ${fname}`);
  const program = { image: img.code, entries: img.entries, relocations: [], imports: [] };
  const placed = placeCall(sig, args, memory, { fsPatterns: true });
  const base = { engine: 'rv32', unit: 'instructions' };
  try {
    const r = interpret(program, fname, [], placed.bytes, {
      registers: placed.registers,
      fregisters: placed.fregisters,
      limit: opts.limit ?? 2e5,
      counts: false,
    });
    const bytes = (r.bytes as Uint8Array).slice(0, memory.length);
    if (r.trap) return { ...base, trap: 'ebreak', limit: false, steps: r.steps, bytes };
    const changed = changedSavedF(placed, r.fregisters);
    if (changed >= 0)
      return { ...base, trap: `callee-saved fs register f${changed} changed`, fault: true, limit: false, steps: r.steps, bytes };
    return { ...base, trap: false, result: readResults(sig, placed, r), limit: false, steps: r.steps, bytes };
  } catch (e) {
    if (!(e instanceof Rv32Fault)) throw e;
    const message = (e as Error).message;
    const limit = /instruction limit/.test(message),
      outside = /outside guest memory/.test(message);
    // an access outside memory traps, as in the evaluator; any other fault breaks the convention
    return { ...base, trap: message, limit, fault: !limit && !outside, steps: 0, bytes: memory.slice() };
  }
}

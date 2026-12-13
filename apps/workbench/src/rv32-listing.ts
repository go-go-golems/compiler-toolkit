import { HELPERS, TRAP_MESSAGES } from '@go-go-golems/ctk-backend/rv32';
import type { CompiledRv32 } from '@go-go-golems/ctk-backend/rv32';
import type { CodeLine, OutputResult, ValueId } from '@go-go-golems/ctk-workbench';
import type { Value } from '@go-go-golems/compiler-toolkit';
import { registers } from '@go-go-golems/rv32';
import type { Line } from '@go-go-golems/rv32';

const meanings = new Map([
  ['__floatsidf', 'signed integer to double'],
  ['__adddf3', 'add two doubles'],
]);

function comment(line: Line, names: Map<string, string>): string | undefined {
  const label = 'label' in line;
  const branch = label ? line.label : line.target;
  const trap = branch && /^trap(\d+)$/.exec(branch);
  if (trap) return (label ? 'trap · ' : 'trap if ') + TRAP_MESSAGES[Number(trap[1])];
  if (branch && /^mc\d+$/.test(branch)) return 'memory bounds check · slow path';
  if (label) return;
  if (line.op === 'ret') return 'return to caller';
  const sym = line.sym;
  if (!sym || (line.op !== 'call' && line.op !== 'tail')) return;
  const name = names.get(sym);
  if (name) return name;
  if (Object.hasOwn(HELPERS, sym)) {
    const helper = HELPERS[sym];
    return (meanings.get(sym) ?? helper.lib) + ' · ' + helper.params.join(', ') + ' → ' + helper.result;
  }
  return;
}

/** The functions to record, and the worker's identities: the C page loads the backends as a bundle of their own. */
export interface Recorded {
  traced: (fn: string) => boolean;
  identify: (v: Value<any>) => ValueId;
}

// emitModule appends funcs and stats together. printAs emits one row per Line
// after the function label. Use the assembler for offsets, never count bytes
// from pseudo-instructions (relaxation and compression change their sizes).
export function rv32Listing(r: CompiledRv32, index: OutputResult['index'], { traced, identify }: Recorded) {
  const symbols: NonNullable<OutputResult['symbols']> = Object.create(null);
  const notes: NonNullable<OutputResult['notes']> = Object.create(null);
  const code: Record<number, CodeLine> = Object.create(null);
  const names = new Map(r.funcs.map((f, i) => [f.name, r.stats[i].name]));
  r.funcs.forEach((fn, i) => {
    const { name, frame } = r.stats[i];
    const start = index[name];
    const address = r.assembled.symbols.get(fn.name);
    if (start === undefined || address === undefined) return;
    const offset = address - r.assembled.base;
    const end = start + 1 + fn.code.length;
    symbols[start] = { name, offset, end };
    notes[start] = { help: `${name} · code +0x${offset.toString(16)} · ${frame} B frame` };
    fn.code.forEach((line, k) => {
      const help = comment(line, names);
      if (help) notes[start + 1 + k] = { help };
      const made = traced(name) ? r.made?.get(line) : undefined;
      if (!made) return;
      const { reads, writes } = 'label' in line ? { reads: [], writes: [] } : registers(line);
      code[start + 1 + k] = {
        ...(made.value ? { values: [identify(made.value).id] } : {}), ...(made.part ? { part: made.part } : {}),
        ...(reads.length ? { reads } : {}), ...(writes.length ? { writes } : {}),
      };
    });
  });
  return { symbols, notes, code };
}

import { graphSnapshot } from '@go-go-golems/ctk-workbench';
import { allocationRows, listing, RA, REGS } from '@go-go-golems/ctk-typed/browser';
import { identify, printFunction } from '@go-go-golems/ctk-workbench/trace';
import type { CompileTrace, Experiment, OutputResult } from '@go-go-golems/ctk-workbench';
import type { TypedGraph } from './compiler.ts';

/** Freeze the selected IR and replace live machine references by IDs before crossing the worker boundary. */
export function nativeOutput(graph: TypedGraph, front: CompileTrace, experiment: Experiment, files: Record<string, string>): OutputResult {
  const start = performance.now();
  const rv = graph.get('rv32');
  const selected = performance.now();
  const image = graph.get('image');
  const assembled = performance.now();
  const trace: CompileTrace = {
    stages: [
      { name: 'select', group: 'rv32', runs: 1, ms: selected - start },
      { name: 'emit', group: 'rv32', runs: 1, ms: assembled - selected },
    ],
    functions: Object.create(null),
  };
  const locations = new Map<number, string>();
  for (const f of rv.fns) {
    if (!Object.hasOwn(front.functions, f.name)) continue;
    const ir = printFunction(f, 'rv32', s => s, true);
    trace.functions[f.name] = [{ stage: 'select', group: 'rv32', seq: front.functions[f.name].length, changed: true, ir }];
    for (const line of ir.lines) if (line.id !== undefined && line.loc) locations.set(line.id, line.loc);
  }

  const registers = allocationRows(rv, graph.get('machine')).map(row => ({
    fn: row.fn,
    stats: { frameBytes: row.frame, spillSlots: row.slots, savedRegisters: row.saved.length },
    intervals: row.intervals.map(({ temp, ...it }) => ({ ...it, value: temp && identify(temp).id })),
  }));

  const index: OutputResult['index'] = Object.create(null);
  const symbols: NonNullable<OutputResult['symbols']> = {};
  const notes: NonNullable<OutputResult['notes']> = {};
  const code: NonNullable<OutputResult['code']> = {};
  const lines = new Map<number, number>();
  const regs = (...rs: (number | undefined)[]) => rs.flatMap(r => r === undefined ? [] : [REGS[r]]);
  const text = listing(image, (line, pc, label) => {
    if (label !== undefined) {
      index[label] = line;
      symbols[line] = { name: label, offset: pc, end: line + 1 + image.fns[label].bytes / 4 };
    } else lines.set(pc, line);
  });
  for (const [pc, line] of lines) {
    const { insn, target } = image.instructions![pc / 4];
    const values = insn.covers?.map(v => identify(v).id);
    const loc = values?.map(id => locations.get(id)).find(s => s !== undefined);
    const help = insn.why ?? insn.covers?.map(String).join(' · ') ?? insn.op;
    notes[line] = { loc, help };
    code[line] = {
      values, part: insn.why, target: target === undefined ? undefined : lines.get(target),
      reads: regs(insn.rs1, insn.rs2, insn.op === 'ret' ? RA : undefined),
      writes: regs(insn.op === 'call' ? RA : insn.rd),
    };
  }
  return {
    target: 'rv32', graph: graphSnapshot(graph), text, binary: image.code, index, code, symbols, notes, trace, program: files,
    experiment: { ...experiment, allocations: { registers } }, ms: performance.now() - start,
  };
}

// verify.ts — what the importer and the translator assume about V8's bytecode, checked rather than trusted.
//
// The importer already checks each instruction on its own: decoded from its bytes, it must print as V8 printed it
// (import-program.ts). What it does not check is how the instructions fit together, which the translator relies on:
//   - every jump goes to the offset of an instruction, the one V8 printed as its target (`(0x… @ 29)`, and a switch's
//     table `{ 0: @88, 1: @117, … }`), and the last instruction does not run off the end;
//   - every register operand names a register of the frame: a local below the register count, a parameter below the
//     parameter count, the context or the closure;
//   - every constant pool index is within the pool, and the distances that jumps take from it are small integers;
//   - every handler range starts and ends at an instruction, and its handler is one.
// `verifyFunction` returns what is wrong, and importProgram refuses a function with any problem (an ImportError).

import { DecodeError, jumpBy, jumpTarget, printInstr, regAfter, regName, regRef } from './decode.ts';
import type { Instr } from './decode.ts';
import type { BytecodeFunction, Constant } from './program.ts';

// ---------------------------------------------------------------- where control goes
/**
 * The operand of each bytecode that indexes the constant pool. V8's operand type (Idx) does not say: feedback slots and
 * context slots are Idx too. From V8 12.4.254.21: the operands bytecode-array-builder.cc fills with a constant pool
 * entry (a name, a SharedFunctionInfo, a scope, a boilerplate, a pattern), and the `…Constant` jumps the writer makes
 * when a distance does not fit the operand (bytecode-array-writer.cc). The two switches index a table of entries.
 */
export const CONSTANT_OPERAND: Readonly<Record<string, number>> = {
  LdaConstant: 0,
  LdaGlobal: 0,
  LdaGlobalInsideTypeof: 0,
  StaGlobal: 0,
  LdaLookupSlot: 0,
  LdaLookupSlotInsideTypeof: 0,
  LdaLookupContextSlot: 0,
  LdaLookupContextSlotInsideTypeof: 0,
  LdaLookupGlobalSlot: 0,
  LdaLookupGlobalSlotInsideTypeof: 0,
  StaLookupSlot: 0,
  GetNamedProperty: 1,
  GetNamedPropertyFromSuper: 1,
  SetNamedProperty: 1,
  DefineNamedOwnProperty: 1,
  CreateClosure: 0,
  CreateBlockContext: 0,
  CreateCatchContext: 1,
  CreateFunctionContext: 0,
  CreateEvalContext: 0,
  CreateWithContext: 1,
  CreateRegExpLiteral: 0,
  CreateArrayLiteral: 0,
  CreateObjectLiteral: 0,
  GetTemplateObject: 0,
  ThrowReferenceErrorIfHole: 0,
  ...Object.fromEntries(
    ['', 'IfNull', 'IfNotNull', 'IfUndefined', 'IfNotUndefined', 'IfUndefinedOrNull', 'IfTrue', 'IfFalse', 'IfJSReceiver', 'IfToBooleanTrue', 'IfToBooleanFalse'].map(c => [`Jump${c}Constant`, 0]),
  ),
};
/** the switches: the operand that starts the table, and the one that gives its length */
const TABLE: Readonly<Record<string, [number, number]>> = { SwitchOnSmiNoFeedback: [0, 1], SwitchOnGeneratorState: [1, 2] };

/** the constant pool indices an instruction names */
export function constantIndices(i: Instr): number[] {
  const t = TABLE[i.name];
  if (t) return Array.from({ length: i.operands[t[1]] }, (_, k) => i.operands[t[0]] + k);
  const k = CONSTANT_OPERAND[i.name];
  return k === undefined ? [] : [i.operands[k]];
}

const smiAt = (constants: readonly Constant[], index: number): number | null => {
  const c = constants[index];
  return c?.kind === 'smi' ? c.value : null;
};

/** Where a jump goes: its distance is its operand (backward for JumpLoop), or, for the `…Constant` forms, a small
 * integer in the constant pool. Null for an instruction that is not a jump, and for a distance that is not one
 * (verifyFunction reports it). */
export function jumpDestination(i: Instr, constants: readonly Constant[]): number | null {
  if (!i.name.startsWith('Jump')) return null;
  if (!i.name.endsWith('Constant')) return jumpTarget(i);
  const distance = smiAt(constants, i.operands[0]);
  return distance === null ? null : jumpBy(i, distance);
}

/** A switch's cases, each value and where it goes: SwitchOnSmiNoFeedback [table start], [table length], [case base],
 * and SwitchOnGeneratorState r, [table start], [table length] (cases from 0). Each entry of the table is a distance
 * (NaN: not a small integer). A value outside the table falls through to the next instruction. */
export function switchTable(i: Instr, constants: readonly Constant[]): [number, number][] {
  const [startAt, lengthAt] = TABLE[i.name];
  const start = i.operands[startAt];
  const base = i.name === 'SwitchOnSmiNoFeedback' ? i.operands[2] : 0;
  return Array.from({ length: i.operands[lengthAt] }, (_, k) => [base + k, jumpBy(i, smiAt(constants, start + k) ?? NaN)]);
}

const ENDS = new Set(['Return', 'Throw', 'ReThrow', 'Jump', 'JumpConstant', 'JumpLoop', 'Abort']);

// ---------------------------------------------------------------- the registers an instruction names
/** every register an instruction reads or writes through its operands, lists and pairs expanded */
export function registerOperands(i: Instr): number[] {
  const out: number[] = [];
  i.types.forEach((ty, j) => {
    const r = i.operands[j];
    const n = ty === 'Reg' || ty === 'RegOut' ? 1 : ty === 'RegPair' || ty === 'RegOutPair' ? 2 : ty === 'RegOutTriple' ? 3 : ty === 'RegList' || ty === 'RegOutList' ? i.operands[j + 1] : 0;
    for (let k = 0; k < n; k++) out.push(regAfter(r, k));
  });
  return out;
}

// ---------------------------------------------------------------- the checks of the import
/** an instruction as V8 prints it, or its name when an operand cannot be printed (a register V8 does not use) */
function shown(i: Instr): string {
  try {
    return printInstr(i);
  } catch (e) {
    if (!(e instanceof DecodeError)) throw e;
    return i.name;
  }
}

/**
 * What is wrong with a function as imported, each as `@offset Instruction: why`; [] when nothing is. `printed` is the
 * text V8 printed for each instruction: when given, the targets V8 printed must be the ones computed here.
 */
export function verifyFunction(f: BytecodeFunction, printed?: readonly string[]): string[] {
  const problems: string[] = [];
  const at = new Set(f.instrs.map(i => i.offset));
  const end = f.instrs.length ? f.instrs[f.instrs.length - 1].offset + f.instrs[f.instrs.length - 1].size : 0;
  const resumes = new Set(f.resumeKind ? f.instrs.filter(i => i.name === 'ResumeGenerator').map(i => i.offset) : []);
  let site = 0;
  const goesTo = (o: number, what: string, report: (why: string) => void): void => {
    if (resumes.has(o)) report('a jump into a resume block');
    if (!at.has(o)) report(`${what} ${Number.isNaN(o) ? 'is not a small integer' : `goes to ${o}, which is not the offset of an instruction`}`);
  };
  f.instrs.forEach((i, k) => {
    const report = (why: string): void => void problems.push(`@${i.offset} ${shown(i)}: ${why}`);
    if (f.resumeKind && (i.name === 'SuspendGenerator' || i.name === 'ResumeGenerator')) {
      const [closure, first, count, index] = i.operands;
      if (closure !== -2 || first !== -7 || !Number.isInteger(count) || count < 0 || count > f.registerCount) return report('invalid frame registers');
      if (i.name === 'SuspendGenerator') {
        const next = f.instrs[k + 1];
        const kinds = f.resumeKind === 'async' ? ['await'] : site === 0 ? ['start'] :
          f.resumeKind === 'async-generator' ? ['await', 'yield', 'yield*'] : ['yield', 'yield*'];
        if (index !== site++ || !kinds.includes(i.symbols[0] ?? '')) report('invalid suspension site');
        if (next?.name !== 'ResumeGenerator' || count !== next.operands[2]) report('missing or mismatched resume');
        else for (const h of f.handlers) {
          if (h.from === next.offset || h.to === next.offset || h.handler === next.offset) report('handler splits a suspension pair');
        }
      } else if (f.instrs[k - 1]?.name !== 'SuspendGenerator') report('resume without suspend');
    }
    if (f.file && i.name === 'LdaModuleVariable') {
      const [index, depth] = i.operands;
      if (depth !== 0 || !Number.isInteger(index) || index < 0 || index >= (f.moduleSlots ?? 0)) report('invalid module binding');
    }
    // ---- the constant pool
    for (const c of constantIndices(i)) if (c >= f.constants.length) report(`constant ${c} is outside the pool of ${f.constants.length}`);
    if (i.name === 'GetTemplateObject' && (f.file || f.address.startsWith('src@') || f.constants[i.operands[0]]?.kind === 'template')) {
      const c = f.constants[i.operands[0]];
      if (c?.kind !== 'template' || !Array.isArray(c.raw) || !Array.isArray(c.cooked) || c.raw.length === 0 ||
        c.raw.length !== c.cooked.length || !c.raw.every(s => typeof s === 'string') ||
        !c.cooked.every(s => s === null || typeof s === 'string')) report('invalid template segments');
    }
    // ---- the registers
    for (const r of registerOperands(i)) {
      let ref;
      try {
        ref = regRef(r);
      } catch (e) {
        if (!(e instanceof DecodeError)) throw e;
        report(e.message);
        continue;
      }
      if (ref.kind === 'local' && ref.index >= f.registerCount) report(`${regName(r)} is outside the ${f.registerCount} registers`);
      if (ref.kind === 'param' && ref.index >= f.parameterCount) report(`${regName(r)} is outside the ${f.parameterCount} parameters (the receiver included)`);
    }
    // ---- jumps: where they go, and where V8 said they go
    const text = printed?.[k] ?? '';
    const printedTarget = / \(0x[0-9a-f]+ @ (\d+)\)$/.exec(text);
    const printedTable = / \{(?: (.*))? \}$/.exec(text);
    let dest: number | null = null;
    if (i.name.startsWith('Jump')) {
      dest = jumpDestination(i, f.constants);
      if (dest === null) report(`its distance, constant ${i.operands[0]}, is not a small integer`);
      else goesTo(dest, 'it', report);
      if (printed && dest !== null && Number(printedTarget?.[1]) !== dest) report(`it goes to ${dest}, V8 printed ${printedTarget ? printedTarget[1] : 'no target'}`);
    } else if (i.name in TABLE) {
      const table = switchTable(i, f.constants);
      for (const [value, o] of table) goesTo(o, `case ${value}`, report);
      const ours = table.map(([value, o]) => `${value}: @${o}`).join(', ');
      if (printed && (printedTable?.[1] ?? '') !== ours) report(`its table is { ${ours} }, V8 printed ${printedTable ? `{ ${printedTable[1] ?? ''} }` : 'none'}`);
    } else if (printedTarget || printedTable) report('V8 printed a target for an instruction that is not a jump');
    // ---- the end
    if (k === f.instrs.length - 1 && !ENDS.has(i.name)) report('the function ends after it, and control would run off the end');
  });
  for (const h of f.handlers) {
    const where = `the handler range (${h.from}, ${h.to}) -> ${h.handler}`;
    if (!at.has(h.from)) problems.push(`${where}: it starts at ${h.from}, which is not the offset of an instruction`);
    if (!at.has(h.to) && h.to !== end) problems.push(`${where}: it ends at ${h.to}, which is not the offset of an instruction`);
    if (!at.has(h.handler)) problems.push(`${where}: its handler ${h.handler} is not the offset of an instruction`);
  }
  return problems;
}

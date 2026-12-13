// front/assembler.ts — the bytecode of one function, built instruction by instruction and laid out: V8 12.4's encoding
// (bytecodes.ts's operand types; decode.ts reads it back), jumps to labels, the constant pool, feedback slots, the
// handler table and source positions. The generator (generate.ts) says what to emit; this file knows how it is encoded.
//
// Layout. An instruction's operands decide its scale: 1 when every scalable operand fits a byte, else the prefix `Wide`
// (2 bytes each) or `ExtraWide` (4). A jump's operand is its distance, which depends on the layout, so the layout is
// computed until it no longer changes: jumps start narrow and only ever widen, so it ends. A distance is measured as V8
// measures it (decode.ts, jumpBy): from the instruction's offset plus its prefix. Backward jumps are `JumpLoop`, whose
// distance counts backward; every other jump goes forward (its operand is unsigned).
//
// Registers are operands as V8 encodes them (decode.ts): local rN is -7 - N, the receiver 2, argument aK is 3 + K,
// the current context -1, the closure -2.

import { BYTECODES } from '../bytecodes.ts';
import type { OperandType } from '../bytecodes.ts';
import { decodeAll } from '../decode.ts';
import type { RawHandler } from '../listing.ts';
import { functionKey } from '../program.ts';
import type { BytecodeFunction, Constant } from '../program.ts';
import { verifyFunction } from '../verify.ts';

export const reg = (index: number): number => -7 - index;
export const regIndex = (operand: number): number => -7 - operand;
export const THIS_REG = 2;
export const arg = (k: number): number => 3 + k;
export const CONTEXT_REG = -1;
export const CLOSURE_REG = -2;

/** V8's runtime function and intrinsic ids (their RuntimeId and IntrinsicId operands), as node 22.23.5 encodes them */
export const RUNTIME_IDS: Readonly<Record<string, number>> = {
  ThrowIteratorResultNotAnObject: 0xce,
  ThrowPatternAssignmentNonCoercible: 0xd1,
  DefineAccessorPropertyUnchecked: 0xfc,
  HaveSameMap: 0x1dd,
};
export const INTRINSIC_IDS: Readonly<Record<string, number>> = {
  _CopyDataProperties: 0x0e,
  _CopyDataPropertiesWithExcludedPropertiesOnStack: 0x0f,
};

/** a position in the code: bound to the index of the instruction that follows it */
export class Label {
  index = -1;
  get bound(): boolean {
    return this.index >= 0;
  }
}

type Operand = number | Label;

interface Pending {
  name: string;
  opcode: number;
  types: readonly OperandType[];
  operands: Operand[];
  symbols: (string | undefined)[];
  pos: number | null;
}

interface HandlerRange {
  from: Label;
  to: Label;
  handler: Label;
  /** the local register (its index) that holds the context the handler runs in */
  data: number;
}

const OPCODES = new Map<string, number>(BYTECODES.map((row, i) => [row[0], i]));
const FIXED: Partial<Record<OperandType, number>> = { Flag8: 1, IntrinsicId: 1, NativeContextIndex: 1, Flag16: 2, RuntimeId: 2 };
const UNSIGNED = new Set<OperandType>(['Idx', 'UImm', 'RegCount']);

/** the scale an operand needs */
function scaleOf(type: OperandType, x: number): 1 | 2 | 4 {
  if (FIXED[type]) return 1;
  if (UNSIGNED.has(type)) {
    if (x < 0) throw new Error(`a ${type} operand cannot be negative: ${x}`);
    return x <= 0xff ? 1 : x <= 0xffff ? 2 : 4;
  }
  return x >= -0x80 && x <= 0x7f ? 1 : x >= -0x8000 && x <= 0x7fff ? 2 : 4;
}

/** the bytecodes whose first operand is a label (their distance) */
const JUMPS = new Set(BYTECODES.map(r => r[0]).filter(n => n.startsWith('Jump') && !n.endsWith('Constant')));

export class Assembler {
  readonly code: Pending[] = [];
  readonly constants: Constant[] = [];
  readonly handlers: HandlerRange[] = [];
  /** switch tables: the constant pool entries to fill with distances once the layout is known */
  private tables: { at: number; switchIndex: number; targets: Label[] }[] = [];
  private pooled = new Map<string, number>();
  private slots = 0;
  private cells = 0;
  private pos: number | null = null;

  /** the source position of the next instruction emitted */
  position(pos: number | null | undefined): void {
    if (pos !== null && pos !== undefined) this.pos = pos;
  }

  emit(name: string, ...operands: Operand[]): void {
    // a short Star for r0 … r15
    if (name === 'Star' && typeof operands[0] === 'number') {
      const r = regIndex(operands[0]);
      if (r >= 0 && r < 16) return this.emit(`Star${r}`);
    }
    const opcode = OPCODES.get(name);
    if (opcode === undefined) throw new Error(`no bytecode ${name}`);
    const [, , ...types] = BYTECODES[opcode];
    if (types.length !== operands.length) throw new Error(`${name}: ${types.length} operands, ${operands.length} given`);
    this.code.push({ name, opcode, types, operands, symbols: [], pos: this.pos });
    this.pos = null;
  }

  /** CallRuntime and InvokeIntrinsic: their ids, and the name the importer would have printed */
  emitRuntime(name: 'CallRuntime' | 'InvokeIntrinsic', fn: string, first: number, count: number): void {
    const id = name === 'CallRuntime' ? RUNTIME_IDS[fn] : INTRINSIC_IDS[fn];
    if (id === undefined) throw new Error(`no id for ${fn}`);
    this.emit(name, id, first, count);
    this.code[this.code.length - 1].symbols[0] = fn;
  }

  bind(label: Label): void {
    if (label.bound) throw new Error('a label bound twice');
    label.index = this.code.length;
  }

  get last(): string | undefined {
    return this.code[this.code.length - 1]?.name;
  }

  /** a fresh feedback slot */
  slot(): number {
    return this.slots++;
  }
  /** a fresh closure feedback cell (CreateClosure's second operand) */
  cell(): number {
    return this.cells++;
  }

  /** the index of a constant: strings and numbers are shared, everything else gets an entry of its own */
  constant(c: Constant): number {
    let key: string | null = null;
    if (c.kind === 'string') key = `s${c.value}`;
    else if (c.kind === 'number') key = `n${Object.is(c.value, -0) ? '-0' : String(c.value)}`;
    if (key !== null) {
      const at = this.pooled.get(key);
      if (at !== undefined) return at;
      this.pooled.set(key, this.constants.length);
    }
    this.constants.push(c);
    return this.constants.length - 1;
  }
  name(s: string): number {
    return this.constant({ kind: 'string', value: s });
  }

  /** SwitchOnSmiNoFeedback: a value `base + k` goes to targets[k]; any other falls through */
  switchOnSmi(targets: Label[], base: number): void {
    const at = this.constants.length;
    for (let k = 0; k < targets.length; k++) this.constants.push({ kind: 'smi', value: 0 });
    this.tables.push({ at, switchIndex: this.code.length, targets });
    this.emit('SwitchOnSmiNoFeedback', at, targets.length, base);
  }

  /** a try range [from, to) whose exceptions go to `handler`, which runs in the context register `data` holds */
  handler(from: Label, to: Label, handler: Label, data: number): void {
    this.handlers.push({ from, to, handler, data: regIndex(data) });
  }

  /** The bytes, laid out; positions by offset. */
  layout(): { bytes: number[]; offsets: number[]; positions: Map<number, number>; handlers: RawHandler[] } {
    const n = this.code.length;
    const scales: (1 | 2 | 4)[] = this.code.map(() => 1);
    const offsets = new Array<number>(n + 1).fill(0);
    const sizeOf = (k: number): number => {
      const p = this.code[k];
      const s = scales[k];
      return (s > 1 ? 1 : 0) + 1 + p.types.reduce((m, t) => m + (FIXED[t] ?? s), 0);
    };
    const at = (l: Label): number => {
      if (!l.bound) throw new Error('a jump to a label never bound');
      return offsets[l.index];
    };
    /** a jump's distance under the current layout */
    const distance = (k: number): number => {
      const p = this.code[k];
      const start = offsets[k] + (scales[k] > 1 ? 1 : 0);
      const to = at(p.operands[0] as Label);
      return p.name === 'JumpLoop' ? start - to : to - start;
    };
    for (let changed = true; changed; ) {
      changed = false;
      for (let k = 0; k < n; k++) offsets[k + 1] = offsets[k] + sizeOf(k);
      for (let k = 0; k < n; k++) {
        const p = this.code[k];
        let need: 1 | 2 | 4 = 1;
        p.operands.forEach((o, j) => {
          const x = o instanceof Label ? distance(k) : o;
          if (o instanceof Label && x < 0) throw new Error(`${p.name}: a jump in the wrong direction (${x})`);
          const s = scaleOf(p.types[j], x);
          if (s > need) need = s;
        });
        if (need > scales[k]) {
          scales[k] = need;
          changed = true;
        }
      }
    }
    for (const t of this.tables) {
      const start = offsets[t.switchIndex] + (scales[t.switchIndex] > 1 ? 1 : 0);
      t.targets.forEach((l, k) => (this.constants[t.at + k] = { kind: 'smi', value: at(l) - start }));
    }
    const bytes: number[] = [];
    const positions = new Map<number, number>();
    this.code.forEach((p, k) => {
      const s = scales[k];
      if (s === 2) bytes.push(0);
      else if (s === 4) bytes.push(1);
      bytes.push(p.opcode);
      p.operands.forEach((o, j) => {
        let x = o instanceof Label ? distance(k) : o;
        const size = FIXED[p.types[j]] ?? s;
        if (x < 0) x += 2 ** (8 * size);
        for (let b = 0; b < size; b++) {
          bytes.push(x % 256);
          x = Math.floor(x / 256);
        }
      });
      if (p.pos !== null) positions.set(offsets[k], p.pos);
    });
    const handlers = this.handlers.map(h => ({ from: at(h.from), to: at(h.to), handler: at(h.handler), prediction: 1, data: h.data }));
    return { bytes, offsets, positions, handlers };
  }

  /** The function, decoded from its bytes and verified as an imported one is. */
  finish(f: { id: string; name: string; address: string; parameterCount: number; registerCount: number; resumeKind?: BytecodeFunction['resumeKind'] }): BytecodeFunction {
    const last = this.code[this.code.length - 1];
    if (!last || !['Return', 'Throw', 'ReThrow', 'Jump', 'JumpLoop'].includes(last.name)) throw new Error(`${f.id}: the code does not end with a return`);
    const { bytes, positions, handlers } = this.layout();
    const instrs = decodeAll(bytes);
    instrs.forEach((ins, k) => (ins.symbols = this.code[k].symbols));
    const fn: BytecodeFunction = { ...f, key: functionKey(f.name, bytes), instrs, positions, constants: this.constants, handlers };
    const problems = verifyFunction(fn);
    if (problems.length) throw new Error(`${f.id}: ${problems[0]}${problems.length > 1 ? ` (and ${problems.length - 1} more)` : ''}`);
    return fn;
  }
}

/** JUMPS: exported for the generator's checks */
export const isJump = (name: string): boolean => JUMPS.has(name);

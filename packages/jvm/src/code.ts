import { ConstantWriter, Writer } from './classfile.ts';

// Every transfer except the local inverted condition uses goto_w. The inverted
// test skips exactly one five-byte instruction, independent of block layout.
interface Target { pc?: number; height?: number }
interface Patch { at: number; target: Target }

export class Code {
  readonly pool: ConstantWriter;
  private readonly out = new Writer();
  private readonly patches: Patch[] = [];
  private readonly frames = new Map<number, number>();
  private height = 0;
  private maxStack = 0;
  constructor(pool: ConstantWriter) { this.pool = pool; }

  private adjust(delta: number): void {
    this.height += delta;
    if (this.height < 0) throw new Error('JVM emission stack underflow');
    this.maxStack = Math.max(this.maxStack, this.height);
    if (this.out.bytes.length > 65535) throw new Error('JVM method exceeds code length limit');
  }
  op(opcode: number, delta: number): void {
    this.out.u1(opcode);
    this.adjust(delta);
  }
  constant(n: number): void {
    n |= 0;
    if (n >= -1 && n <= 5) this.out.u1(n + 3);
    else if (n >= -128 && n <= 127) this.out.u1(0x10).u1(n & 255);
    else if (n >= -32768 && n <= 32767) this.out.u1(0x11).u2(n & 65535);
    else this.out.u1(0x13).u2(this.pool.integer(n));
    this.adjust(1);
  }
  local(slot: number, load: boolean): void {
    const op = load ? 0x15 : 0x36;
    if (slot < 4) this.out.u1((load ? 0x1a : 0x3b) + slot);
    else if (slot <= 255) this.out.u1(op).u1(slot);
    else this.out.u1(0xc4).u1(op).u2(slot);
    this.adjust(load ? 1 : -1);
  }
  call(ref: number, argc: number): void {
    this.out.u1(0xb8).u2(ref);
    this.adjust(1 - argc);
  }
  mark(target: Target, height = 0): void {
    if (target.height !== undefined && target.height !== height) throw new Error('inconsistent JVM stack height');
    target.pc = this.out.bytes.length;
    target.height = this.height = height;
    this.frames.set(target.pc, height);
  }
  jump(target: Target): void {
    if (target.height !== undefined && target.height !== this.height) throw new Error('inconsistent JVM jump height');
    target.height = this.height;
    this.patches.push({ at: this.out.bytes.length, target });
    this.out.u1(0xc8).u4(0);
  }
  private expectHeight(n: number): void {
    if (this.height !== n) throw new Error('unexpected JVM stack height ' + this.height);
  }
  // Enter the chosen arm on an empty stack. Both paths must supply 'results' words.
  choose(opcode: number, consumed: number, yes: () => void, no: () => void, results: 0 | 1): void {
    const other: Target = {}, join: Target = {};
    this.out.u1(opcode).u2(8);
    this.adjust(-consumed);
    this.expectHeight(0);
    this.jump(other);
    this.mark({});
    yes();
    if (results) this.jump(join);
    this.mark(other);
    no();
    if (results) {
      this.expectHeight(results);
      this.mark(join, results);
    }
  }
  finish(maxLocals: number) {
    if (this.height !== 0) throw new Error('unbalanced JVM method');
    for (const { at, target } of this.patches) {
      if (target.pc === undefined) throw new Error('missing JVM branch destination');
      const offset = target.pc - at;
      for (let i = 0; i < 4; i++) this.out.bytes[at + 1 + i] = (offset >>> (24 - 8 * i)) & 255;
    }
    // All locals have type int after the prologue. Encode that array once.
    const maps = new Writer().u2(this.frames.size);
    let previous = -1;
    for (const [pc, height] of this.frames) {
      const delta = pc - previous - 1;
      if (previous === -1) {
        maps.u1(255).u2(delta).u2(maxLocals);
        for (let i = 0; i < maxLocals; i++) maps.u1(1);
        maps.u2(height);
      } else maps.u1(height ? 247 : 251).u2(delta); // same_locals_1_stack_item_extended or same_frame_extended
      if (height) maps.u1(1);
      previous = pc;
    }
    return { maxStack: this.maxStack, maxLocals, code: new Uint8Array(this.out.bytes), stackMaps: maps };
  }
}

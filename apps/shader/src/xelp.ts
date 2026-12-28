import { littleEndian } from './words.ts';
import type { Plan } from './select.ts';

// Gen12.0 Align1, SIMD8, direct GRFs, uncompressed 128-bit instructions.
// Field references and hardware assumptions are in docs/mesa.md.
const opcode = { add: 64, mul16: 65, mov: 97, and: 101, or: 102, xor: 103, shr: 104, shl: 105 };
const ud = 2,
  uw = 1;
const exec8 = 3 << 16,
  noMask = 1 << 31;
const dist1 = 1 << 8; // wait for the most recent in-order instruction
const grf = (nr: number) => (nr << 8) | 4;
const region = (nr: number) => grf(nr) | 0x460001; // <8;8,1>
const dst = (nr: number, type = ud) => (nr << 24) | 0x50000 | (type << 4);

/** Split immediate message descriptor. exDesc here contains only the second payload length. */
function send(sfid: number, desc: number, src0: number, src1: number, dest: number, end = false) {
  // SEND with RegDist=1 allocates SBID 0 for data traffic, 1 for EOT.
  const dep = (end ? 0x91 : 0x90) << 8;
  return [
    (end ? noMask : 0) | exec8 | dep | 49,
    (dest ? grf(dest) << 16 : 0) | (((desc >>> 20) & 31) << 19) | (end ? 4 : 0),
    (sfid << 28) | ((desc & 2047) << 17) | grf(src0) | (((desc >>> 25) & 31) << 3),
    ((desc >>> 30) << 26) | (((desc >>> 11) & 511) << 17) | (src1 ? grf(src1) | 8 : 0),
  ];
}

export function encode(p: Plan, fromPayload = false): Uint8Array {
  const w: number[] = [];
  // One thread per group. r0.1 is workgroup X. Construct x = 8*group + lane.
  if (!fromPayload) w.push(exec8 | 97, dst(3, uw) | 0x4000, 0, 0x76543210); // packed UV lane numbers
  w.push(exec8 | 105, dst(4) | 0x8200, (ud << 24) | grf(0) | (4 << 3), 3);
  // With the lane vector in r1, consume its eight dwords before reusing r1 for global X.
  const type = fromPayload ? ud : uw;
  w.push(exec8 | dist1 | 64, dst(1) | 0x200, (type << 24) | region(4), region(fromPayload ? 1 : 3));
  w.push(exec8 | dist1 | 105, dst(2) | 0x8200, (ud << 24) | region(1), 2); // byte address
  // HDC1, one channel, SIMD8. mlen=1, rlen=1, BTI=0.
  w.push(...send(12, 0x02106e00, 2, 0, 4));
  w.push(noMask | 0x2001, 0x10000, 0, 0); // sync.nop {$0.dst} completes the read
  for (const v of p.order) {
    const out = dst(p.physical.get(v)!);
    const a = p.physical.get(v.args[0]);
    const b = p.physical.get(v.args[1]);
    const head = exec8 | dist1;
    if (v.is('mov')) {
      w.push(head | opcode.mov, out | 0x4200, 0, v.imm);
    } else if (v.is('shl') || v.is('shr')) {
      w.push(head | opcode[v.kind], out | 0x8200, (ud << 24) | region(a!), v.imm);
    } else if (v.is('mul16')) {
      // <16;8,2>:uw indexes alternating halfwords in the second input.
      w.push(head | opcode.mul16, out | 0x200, (uw << 24) | region(a!), 0x560002 | grf(b!) | (v.high ? 16 : 0));
    } else if (v.is('add') || v.is('and') || v.is('or') || v.is('xor')) {
      w.push(head | opcode[v.kind], out | 0x200, (ud << 24) | region(a!), region(b!));
    } else throw Error('unencodable operation ' + v.kind);
  }
  // HDC1 split write to BTI 1. EOT must source r112..r127 on this generation.
  w.push(...send(12, 0x02026e01, 2, p.result, 0));
  w.push(noMask | exec8 | 97, dst(127) | 0x200, region(0), 0);
  w.push(...send(7, 0x02000000, 127, 0, 0, true));
  return littleEndian(w);
}

/** Offsets relative to the instruction and surface state bases. The OS installs the descriptor at slot zero. */
export function dispatch(words: number, kernelOffset: number, tableOffset: number, descriptorOffset = 0) {
  return state(words, kernelOffset, tableOffset, descriptorOffset, 0);
}

/** One cross-thread GRF containing local X, paired with code that consumes it. */
export function lanePayload(plan: Plan) {
  return {
    code: encode(plan, true),
    // Hardware loads a 64-byte chunk, while the descriptor exposes just its first GRF.
    curbe: littleEndian([0, 1, 2, 3, 4, 5, 6, 7, 0, 0, 0, 0, 0, 0, 0, 0]),
    dispatch: (words: number, kernelOffset: number, tableOffset: number, descriptorOffset = 0) =>
      state(words, kernelOffset, tableOffset, descriptorOffset, 1),
  };
}

function state(
  words: number,
  kernelOffset: number,
  tableOffset: number,
  descriptorOffset: number,
  crossThread: 0 | 1,
) {
  if (!Number.isInteger(words) || words <= 0 || words % 8 || words > 8 * 65535)
    throw Error('expected 1..65535 full SIMD8 workgroups');
  if (!Number.isInteger(kernelOffset) || kernelOffset < 0 || kernelOffset >= 2 ** 48 || kernelOffset % 64)
    throw Error('kernel offset must be unsigned, 48-bit and 64-byte aligned');
  if (!Number.isInteger(tableOffset) || tableOffset < 0 || tableOffset >= 65536 || tableOffset % 32)
    throw Error('binding table offset must be unsigned, 16-bit and 32-byte aligned');
  if (
    !Number.isInteger(descriptorOffset) ||
    descriptorOffset < 0 ||
    descriptorOffset > 0xffffffe0 ||
    descriptorOffset % 32
  )
    throw Error('descriptor offset must be unsigned, 32-bit and 32-byte aligned');
  const groups = words / 8;
  return {
    groups,
    bytesPerBinding: 4 * words,
    // No samplers, barriers or shared memory. One thread. Disable mid-thread preemption.
    descriptor: littleEndian([
      kernelOffset,
      Math.floor(kernelOffset / 2 ** 32),
      1 << 20,
      0,
      tableOffset | 2,
      0,
      1,
      crossThread,
    ]),
    // MEDIA_INTERFACE_DESCRIPTOR_LOAD from dynamic state, 32 bytes at slot zero.
    load: littleEndian([0x70020002, 0, 32, descriptorOffset]),
    // GPGPU_WALKER and MEDIA_STATE_FLUSH only. This fragment requires installed state.
    walker: littleEndian([0x7105000d, 0, 0, 0, 0, 0, 0, groups, 0, 0, 1, 0, 1, 0xff, 0xffffffff, 0x70040000, 0]),
  };
}

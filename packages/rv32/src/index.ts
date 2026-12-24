// @go-go-golems/rv32 — RV32IMFC for the ESP32-P4: ISA tables, an encoder with RVC and relaxation byte-identical to
// GNU as + ld, a decoder and disassembler, an emulator with exact binary32 arithmetic, and code images.
export * from './isa.ts';
export { form, expand, branchBase, cj, cjal, cbeqz, cbnez, cjOk, cbOk, isC, type Piece, type Base } from './rvc.ts';
export { assemble, type Func, type Line, type Label, type Table, type FuncTable, type Reloc, type RelocKind, type AsmOptions, type Assembled } from './asm.ts';
export { printAs, printInst, registers, linkerScript } from './print.ts';
export { crc32 } from './crc32.ts';
export { decode32, decodeC, expandC, decodeAt, disasm, format, branchOffset, jalOffset, type Decoded } from './decode.ts';
export { Machine, Rv32Fault, RETURN_ADDRESS, type Region, type Hook, type Counters, type CallResult } from './emu.ts';
export * as f32 from './f32.ts';
export { writeImage, readImage, relocate, loadImage, imageOf, abiHash, utf8, fromUtf8, ImageError, IMAGE_MAGIC, IMAGE_VERSION, HEADER_SIZE, RELOCATABLE, type Image, type ImageInput } from './image.ts';
export { CycleModel, EV, EVI, diffCounters } from './cycles/model.ts';
export type { P4Params, CycleCounters } from './cycles/model.ts';
export { P4_V1 } from './cycles/p4-v1.ts';
export { MemSys, memOf, MEM_NAMES, M_NONE, M_SPM, M_FLASH, M_PSRAM, M_ROM, M_SRAM, P_HIT, P_L2, P_EXT, P_INT, P_XL2, P_XEXT } from './cycles/memsys.ts';
export type { Geometry, MemCounts } from './cycles/memsys.ts';
export { Cache } from './cycles/cache.ts';
export type { CacheGeometry } from './cycles/cache.ts';
export { BranchPredictor } from './cycles/bpred.ts';
export type { PredictorParams } from './cycles/bpred.ts';
export {
  pieState, pieExec, lanes as pieLanes, setLanes as pieSetLanes, encodePie, decodePie, formatPie, printPie, pieRegs, isPie,
  PIE_NAMES, PIE_OPCODES, type PieState, type PieMem, type PieRegs,
} from './pie.ts';
export { PIE_OPS, type PieOpDef, type PieOperandDef } from './pie-ops.ts';

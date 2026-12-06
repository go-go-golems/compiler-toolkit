// @go-go-golems/rv32 — RV32IMFC for the ESP32-P4: ISA tables, an encoder with RVC and relaxation byte-identical to
// GNU as + ld, a decoder and disassembler, an emulator with exact binary32 arithmetic, and code images.
export * from './isa.ts';
export { form, expand, branchBase, cj, cjal, cbeqz, cbnez, cjOk, cbOk, isC, type Piece, type Base } from './rvc.ts';
export { assemble, type Func, type Line, type Label, type Table, type Reloc, type RelocKind, type AsmOptions, type Assembled } from './asm.ts';
export { printAs, printInst, linkerScript } from './print.ts';
export { crc32 } from './crc32.ts';
export { decode32, decodeC, expandC, decodeAt, disasm, format, branchOffset, jalOffset, type Decoded } from './decode.ts';
export { Machine, Rv32Fault, RETURN_ADDRESS, type Region, type Hook, type Counters, type CallResult } from './emu.ts';
export * as f32 from './f32.ts';
export { writeImage, readImage, relocate, loadImage, imageOf, abiHash, utf8, fromUtf8, ImageError, IMAGE_MAGIC, IMAGE_VERSION, HEADER_SIZE, RELOCATABLE, type Image, type ImageInput } from './image.ts';

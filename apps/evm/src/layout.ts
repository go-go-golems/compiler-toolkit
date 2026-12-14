import type { ObjectTree } from './check.ts';
import type { Instruction } from './stack.ts';
import { fail, IMAGE_LIMIT } from './parse.ts';

type Span = { offset: number; size: number };
type Line = { offset: number; at: string } & (
  | { ins: Instruction; operand?: bigint }
  | { section: 'object' | 'data'; name: string; size: number }
);
export type Image = { bytes: Uint8Array; symbols: Map<string, Span>; lines: Line[] };

// PUSH2 covers the entire image, including data and self-size references.
// Each child is assembled in its own address space before its parent.
export function assemble(tree: ObjectTree<Instruction[]>): Image {
  const labels = new Map<string, number>(), symbols = new Map<string, Span>();
  let size = 0;
  for (const ins of tree.code) {
    if (ins.label) labels.set(ins.label, size);
    size += ins.immediate === undefined ? 1 : 1 + ins.opcode - 0x5f;
  }
  const ordered = [...tree.parts].sort((a, b) => Number(a.name === '.metadata') - Number(b.name === '.metadata'));
  const parts = ordered.map(part => {
    const image = 'bytes' in part ? part : assemble(part);
    const offset = size;
    size += image.bytes.length;
    if (size > IMAGE_LIMIT) fail(part.at, 'object exceeds 65535 bytes');
    if (!part.name.includes('.')) {
      symbols.set(part.name, { offset, size: image.bytes.length });
      if ('symbols' in image) for (const [path, span] of image.symbols)
        if (path !== part.name) symbols.set(part.name + '.' + path, { ...span, offset: offset + span.offset });
    }
    return { name: part.name, offset, at: part.at, image };
  });
  if (size > IMAGE_LIMIT) fail(tree.at, 'object exceeds 65535 bytes');
  symbols.set(tree.name, { size, offset: 0 });
  const bytes = new Uint8Array(size), lines: Line[] = [];
  let pc = 0;
  for (const ins of tree.code) {
    const offset = pc;
    bytes[pc++] = ins.opcode;
    const line: Line = { offset, at: ins.at, ins };
    const imm = ins.immediate;
    if (imm !== undefined) {
      let n: bigint;
      if (typeof imm === 'bigint') n = imm;
      else if (imm.kind === 'label') n = BigInt(labels.get(imm.target) ?? fail(ins.at, 'missing jump label ' + imm.target));
      else {
        const span = symbols.get(imm.target) ?? fail(ins.at, 'unresolved data ' + imm.target);
        n = BigInt(imm.kind === 'datasize' ? span.size : span.offset);
      }
      const width = ins.opcode - 0x5f;
      if (width) line.operand = n;
      for (let i = width - 1; i >= 0; i--) {
        bytes[pc + i] = Number(n & 255n);
        n >>= 8n;
      }
      if (n) fail(ins.at, 'immediate exceeds PUSH width');
      pc += width;
    }
    lines.push(line);
  }
  for (const { name, offset, at, image } of parts) {
    bytes.set(image.bytes, offset);
    lines.push({ offset, at, section: 'lines' in image ? 'object' : 'data', name, size: image.bytes.length });
    if ('lines' in image) for (const line of image.lines) lines.push({ ...line, offset: offset + line.offset });
  }
  return { bytes, symbols, lines };
}

export function listing(image: Image) {
  return image.lines.map(line => {
    let text: string;
    if ('ins' in line) {
      const { ins, operand } = line, imm = ins.immediate;
      text = ins.name + (ins.label ? ' ' + ins.label : '');
      if (operand !== undefined) text += ' 0x' + operand.toString(16).padStart((ins.opcode - 0x5f) * 2, '0');
      if (typeof imm === 'object') text += ' ' + imm.kind + '(' + imm.target + ')';
    } else text = line.section + ' ' + JSON.stringify(line.name) + ' (' + line.size + ' bytes)';
    return line.offset.toString(16).padStart(4, '0') + '  ' + text + '  @' + line.at;
  }).join('\n');
}

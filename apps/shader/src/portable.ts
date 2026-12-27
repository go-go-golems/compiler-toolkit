import type { Shader, Word } from './ir.ts';
import { littleEndian } from './words.ts';

export const binary = { add: 128, mul: 132, shr: 194, shl: 196, or: 197, xor: 198, and: 199 } as const;
const symbol = { add: '+', mul: '*', shr: '>>', shl: '<<', or: '|', xor: '^', and: '&' };

export function wgsl(m: Shader): string {
  const f = m.fn('main');
  const lines = [
    '@group(0) @binding(0) var<storage, read> src: array<u32>;',
    '@group(0) @binding(1) var<storage, read_write> dst: array<u32>;',
    '@compute @workgroup_size(8, 1, 1)',
    'fn main(@builtin(global_invocation_id) gid: vec3<u32>) {',
    '  let i = gid.x;',
    '  let x = src[i];',
  ];
  const ref = (v: Word) => (v === f.params[0] ? 'i' : v === f.params[1] ? 'x' : 'v' + v.id);
  for (const v of f.values()) {
    if (v.is('ret')) lines.push('  dst[i] = ' + ref(v.arg(0)) + ';');
    else {
      const rhs = v.is('const')
        ? v.value + 'u'
        : ref(v.arg(0)) + ' ' + symbol[v.kind as keyof typeof symbol] + ' ' + ref(v.arg(1));
      lines.push('  let ' + ref(v) + ' = ' + rhs + ';');
    }
  }
  return [...lines, '}', ''].join('\n');
}

/** Direct SPIR-V 1.3 writer for the Vulkan 1.1 logical addressing environment. */
export function spirv(m: Shader): Uint8Array {
  const f = m.fn('main');
  const words: number[] = [0x07230203, 0x00010300, 0, 0, 0];
  function op(code: number, ...args: number[]) {
    words.push(((args.length + 1) << 16) | code, ...args);
  }
  const voidTy = 1,
    fnTy = 2,
    u32 = 3,
    vec3 = 4,
    pVec = 5,
    pInput = 6,
    arr = 7,
    block = 8,
    pBlock = 9,
    pWord = 10;
  const gid = 11,
    src = 12,
    dst = 13,
    main = 14,
    zero = 15;
  let next = 16;
  op(17, 1); // Shader
  op(14, 0, 1); // Logical GLSL450
  op(15, 5, main, 0x6e69616d, 0, gid); // GLCompute "main"
  op(16, main, 17, 8, 1, 1);
  op(71, gid, 11, 28); // BuiltIn GlobalInvocationId
  op(71, arr, 6, 4); // ArrayStride
  op(71, block, 2);
  op(72, block, 0, 35, 0); // Offset
  for (const [id, binding] of [
    [src, 0],
    [dst, 1],
  ]) {
    op(71, id, 34, 0);
    op(71, id, 33, binding);
    op(71, id, binding === 0 ? 24 : 25); // NonWritable / NonReadable
  }
  op(19, voidTy);
  op(33, fnTy, voidTy);
  op(21, u32, 32, 0);
  op(23, vec3, u32, 3);
  op(32, pVec, 1, vec3);
  op(32, pInput, 1, u32);
  op(29, arr, u32);
  op(30, block, arr);
  op(32, pBlock, 12, block);
  op(32, pWord, 12, u32);
  op(59, pVec, gid, 1);
  op(59, pBlock, src, 12);
  op(59, pBlock, dst, 12);
  op(43, u32, zero, 0);
  const ids = new Map<Word, number>();
  for (const v of f.values('const')) {
    ids.set(v, next);
    op(43, u32, next++, v.value);
  }
  op(54, voidTy, main, 0, fnTy);
  op(248, next++);
  const xi = next++,
    i = next++,
    ptr = next++,
    x = next++;
  op(65, pInput, xi, gid, zero);
  op(61, u32, i, xi);
  op(65, pWord, ptr, src, zero, i);
  op(61, u32, x, ptr);
  ids.set(f.params[0], i);
  ids.set(f.params[1], x);
  for (const v of f.values()) {
    if (v.is('const')) continue;
    if (v.is('ret')) {
      const out = next++;
      op(65, pWord, out, dst, zero, i);
      op(62, out, ids.get(v.arg(0))!);
      continue;
    }
    const code = binary[v.kind as keyof typeof binary];
    if (code === undefined) throw Error('no SPIR-V opcode for ' + v.kind);
    ids.set(v, next);
    op(code, u32, next++, ...v.args.map((a) => ids.get(a)!));
  }
  op(253);
  op(56);
  words[3] = next;
  return littleEndian(words);
}

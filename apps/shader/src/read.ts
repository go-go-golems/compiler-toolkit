// Profile importer for already validated Vulkan 1.1 modules. This is not spirv-val.
import { kernel } from './ir.ts';
import type { Word, Shader } from './ir.ts';
import { binary } from './portable.ts';

interface Inst {
  op: number;
  a: number[];
  offset: number;
}
const ops = new Map(Object.entries(binary).map(([name, n]) => [Number(n), name as keyof typeof binary]));
function requireProfile(ok: unknown, detail: string): asserts ok {
  if (!ok) throw Error('SPIR-V map profile: ' + detail);
}
function decode(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const word = (i: number) => view.getUint32(i * 4, true);
  requireProfile(
    data.length >= 20 &&
      data.length % 4 === 0 &&
      word(0) === 0x07230203 &&
      word(1) === 0x10300 &&
      word(3) > 0 &&
      word(4) === 0,
    'expected little-endian 1.3 header',
  );
  const list: Inst[] = [];
  for (let i = 5; i < data.length / 4;) {
    const n = word(i) >>> 16;
    requireProfile(n && i + n <= data.length / 4, 'bad instruction length at word ' + i);
    list.push({ op: word(i) & 65535, a: Array.from({ length: n - 1 }, (_, k) => word(i + k + 1)), offset: i });
    i += n;
  }
  return list;
}

/** Lift a global-X map. Refuse any pointer or memory effect that the wrapper cannot represent. */
export function readSpirv(data: Uint8Array): Shader {
  const list = decode(data);
  const one = (op: number) => {
    const hits = list.filter((v) => v.op === op);
    requireProfile(hits.length === 1, 'expected one opcode ' + op);
    return hits[0].a;
  };
  requireProfile(one(17).join() === '1' && one(14).join() === '0,1', 'expected Shader and Logical GLSL450');
  const entry = one(15),
    main = one(54);
  requireProfile(
    entry.length === 5 && entry[0] === 5 && entry[1] === main[1] && entry[2] === 0x6e69616d && entry[3] === 0,
    'expected compute main with GlobalInvocationId',
  );
  requireProfile(one(16).join() === main[1] + ',17,8,1,1', 'expected LocalSize 8 1 1');
  one(248);
  one(253);
  one(56);
  const gid = entry[4];
  const types = new Map<number, Inst>(),
    vars = new Map<number, number>();
  const constants = new Map<number, number>();
  const unsigned = new Set<number>();
  const decor = new Map<string, number>();
  const slots = new Map<number, number>();
  const local = new Set<number>();
  const decorations = (id: number, kind: number) => decor.get(id + ':' + kind);
  const type = (id: number, op: number) => {
    const t = types.get(id);
    requireProfile(t?.op === op, 'unexpected type %' + id);
    return t.a;
  };
  for (const ins of list) {
    const { op, a, offset } = ins;
    const [id, k, n] = a;
    switch (op) {
      case 0:
      case 3:
      case 4:
      case 5:
      case 6:
      case 7:
      case 8:
      case 11:
      case 14:
      case 15:
      case 16:
      case 17:
      case 19:
      case 33:
      case 54:
      case 56:
      case 248:
      case 253:
      case 317:
      case 330:
        break;
      case 21:
        requireProfile(k === 32, 'only 32-bit integers');
        if (!n) unsigned.add(id);
        types.set(id, ins);
        break;
      case 23:
      case 29:
      case 30:
      case 32:
        types.set(id, ins);
        break;
      case 43:
        type(id, 21);
        requireProfile(unsigned.has(id) || n === 0, 'only signed zero as member index');
        constants.set(k, n);
        break;
      case 44:
        requireProfile(
          decorations(k, 11) === 25 &&
            a
              .slice(2)
              .map((j) => constants.get(j))
              .join() === '8,1,1',
          'unexpected workgroup constant',
        );
        break;
      case 71:
        requireProfile([2, 6, 11, 24, 25, 33, 34].includes(k), 'unsupported decoration ' + k);
        decor.set(id + ':' + k, n ?? 1);
        break;
      case 72:
        requireProfile(k === 0 && [24, 25, 35].includes(n), 'unsupported member decoration');
        if (n === 35) decor.set(id + ':35', a[3]);
        break;
      case 59: {
        const [, storage, pointee] = type(id, 32);
        requireProfile(storage === n && a.length === 3, 'variable initializer or storage class');
        if (storage === 7) {
          requireProfile(unsigned.has(pointee), 'expected local u32');
          local.add(k);
        } else if (storage === 1) {
          const vec = type(pointee, 23);
          requireProfile(
            k === gid && decorations(k, 11) === 28 && unsigned.has(vec[1]) && vec[2] === 3,
            'expected GlobalInvocationId',
          );
        } else {
          const struct = type(pointee, 30),
            arr = type(struct[1], 29);
          const binding = decorations(k, 33);
          requireProfile(
            storage === 12 &&
              struct.length === 2 &&
              decorations(pointee, 2) === 1 &&
              decorations(pointee, 35) === 0 &&
              unsigned.has(arr[1]) &&
              decorations(arr[0], 6) === 4 &&
              decorations(k, 34) === 0 &&
              (binding === 0 || binding === 1) &&
              !slots.has(binding),
            'expected distinct set 0 storage bindings with stride 4',
          );
          slots.set(binding, k);
        }
        vars.set(k, storage);
        break;
      }
      case 61:
      case 62:
      case 65:
        break;
      default:
        requireProfile(ops.has(op), 'unsupported opcode ' + op + ' at word ' + offset);
    }
  }
  requireProfile(vars.get(gid) === 1 && slots.has(1), 'missing gid or output');
  return kernel((b, i, x) => {
    const values = new Map<number, Word>(),
      pointers = new Map<number, number>();
    let result: Word | undefined;
    function get(id: number) {
      const v = values.get(id);
      requireProfile(v, 'undefined value %' + id);
      return v;
    }
    for (const { op, a, offset } of list) {
      b.loc('word ' + offset, 'Op' + op);
      const [ty, id, base, index, element] = a;
      if (op === 43) values.set(id, b.const(base));
      if (op === 65) {
        const ptr = type(ty, 32);
        requireProfile(
          unsigned.has(ptr[2]) && vars.get(base) === ptr[1] && constants.get(index) === 0,
          'expected a word pointer at member zero',
        );
        if (base === gid) requireProfile(a.length === 4, 'expected gid.x');
        else requireProfile(a.length === 5 && get(element) === i, 'only buffer[gid.x] is supported');
        pointers.set(id, base);
      }
      if (op === 61) {
        requireProfile(unsigned.has(ty) && a.length === 3, 'expected plain u32 load');
        if (local.has(base)) values.set(id, get(base));
        else {
          const obj = pointers.get(base);
          requireProfile(obj !== undefined && (obj === gid || obj === slots.get(0)), 'unsupported load');
          values.set(id, obj === gid ? i : x);
        }
      }
      if (op === 62) {
        requireProfile(a.length === 2, 'unexpected memory operand');
        if (local.has(ty)) values.set(ty, get(id));
        else {
          requireProfile(pointers.get(ty) === slots.get(1) && !result, 'expected one output store');
          result = get(id);
        }
      }
      const name = ops.get(op);
      if (name) {
        requireProfile(unsigned.has(ty) && a.length === 4, 'expected binary u32 operation');
        values.set(id, b[name](get(base), get(index)));
      }
    }
    requireProfile(result, 'no output store');
    return result;
  });
}

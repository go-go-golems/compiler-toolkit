// builtins.ts — FuncLower's builtins (a part of the FuncLower class, attached in function.ts): the `builtin` nodes
// sema leaves to the lowering, as mid ops or short sequences: math with a mid op (sqrt, fabs, floor, copysign, fmin,
// …), bit counts and byte swaps, floating-point classification and quiet comparisons, alloca and
// __builtin_frame_address, trap, memcpy, memmove and memset, GCC's __sync operations (one thread: a load, the
// operation, a store), and setjmp and longjmp (whose lowering is in sjlj.ts).

import { fail } from '../diag.ts';
import type { CType } from '../sema/types.ts';
import type { TExpr } from '../sema/tast.ts';
import type { FuncLower, Value } from './function.ts';
import { wt, G_SP } from './layout.ts';

export const builtinMethods = {
  /**
   * GCC's __sync builtins (sema): one thread, so a load, the operation and a store. a[0] is the pointer; the value
   * read is the old one, the one stored the new one
   */
  sync(this: FuncLower, e: TExpr & { k: 'builtin' }, a: Value[]): Value | null {
    const t = (e.args[0].type as CType & { k: 'ptr' }).to;
    const w = wt(t);
    const p = a[0];
    if (e.name === 'sync_release') {
      this.storeNode(t, p, 0, w === 'i64' ? this.i64(0n) : this.i32(0));
      return null;
    }
    const old = this.loadNode(t, p, 0);
    if (e.name === 'sync_cas' || e.name === 'sync_bool_cas') {
      const eq = this.op(`${w}.eq`, old, a[1]);
      this.storeNode(t, p, 0, this.b.select(a[2], old, eq));
      return e.name === 'sync_cas' ? old : eq;
    }
    const m = /^sync_(fetch_)?(\w+?)(_fetch)?$/.exec(e.name)!;
    const op = m[2];
    let nv: Value;
    if (op === 'xchg') nv = a[1];
    else if (op === 'nand') nv = this.op(`${w}.xor`, this.op(`${w}.and`, old, a[1]), w === 'i64' ? this.i64(-1n) : this.i32(-1));
    else nv = this.op(`${w}.${op}`, old, a[1]);
    this.storeNode(t, p, 0, nv);
    return m[1] ? old : nv;
  },

  builtin(this: FuncLower, e: TExpr & { k: 'builtin' }): Value | null {
    const b = this.b;
    if (e.name === 'setjmp') {
      // its work was done where its statement was split (sjSplit); here is its value
      if (e !== this.sjSite)
        return fail(
          e.pos,
          'setjmp is supported where it is evaluated first in its statement (C11 7.13.1.1: the whole controlling expression, compared with a constant, negated, or an expression statement; also `x = setjmp(env)`), not inside a statement expression',
        );
      return this.sjValue;
    }
    if (e.name === 'longjmp') {
      this.longjmp(e);
      return null;
    }
    const a0 = e.args.map(x => this.gen(x));
    const a = a0.map(v => this.r(v));
    if (e.name.startsWith('sync_')) return this.sync(e, a);
    switch (e.name) {
      case 'sqrt':
      case 'fabs':
      case 'floor':
      case 'ceil':
      case 'trunc':
      case 'nearbyint':
      case 'rint':
      case 'copysign':
      case 'fmin':
      case 'fmax': {
        const w = wt(e.type);
        const n = { fabs: 'abs', nearbyint: 'nearest', rint: 'nearest', fmin: 'min', fmax: 'max' }[e.name as string] ?? e.name;
        return this.op(`${w}.${n}`, ...a);
      }
      case 'clz':
      case 'ctz':
      case 'popcount':
        return this.op(`i32.${e.name === 'popcount' ? 'popcnt' : e.name}`, a[0]);
      case 'clz64':
      case 'ctz64':
      case 'popcount64':
        return this.op('i32.wrap_i64', this.op(`i64.${e.name === 'popcount64' ? 'popcnt' : e.name.slice(0, 3)}`, a[0]));
      case 'bswap16':
        return this.op('i32.and', this.op('i32.or', this.op('i32.shl', a[0], this.i32(8)), this.op('i32.shr_u', a[0], this.i32(8))), this.i32(0xffff));
      case 'bswap32': {
        const byte = (sh: number, to: number) => {
          const x = this.op('i32.and', this.op('i32.shr_u', a[0], this.i32(sh)), this.i32(0xff));
          return to ? this.op('i32.shl', x, this.i32(to)) : x;
        };
        return this.op('i32.or', this.op('i32.or', byte(0, 24), byte(8, 16)), this.op('i32.or', byte(16, 8), byte(24, 0)));
      }
      case 'bswap64': {
        let acc: Value | null = null;
        for (let k = 0; k < 8; k++) {
          const x = this.op('i64.and', this.op('i64.shr_u', a[0], this.i64(BigInt(8 * k))), this.i64(0xffn));
          const y = this.op('i64.shl', x, this.i64(BigInt(56 - 8 * k)));
          acc = acc ? this.op('i64.or', acc, y) : y;
        }
        return acc!;
      }
      case 'ffs': {
        // ffs(x) = 32 - clz(x & -x): the lowest set bit isolated; 0 when x is 0
        const low = this.op('i32.and', a[0], this.op('i32.sub', this.i32(0), a[0]));
        return this.op('i32.sub', this.i32(32), this.op('i32.clz', low));
      }
      case 'ffs64': {
        const low = this.op('i64.and', a[0], this.op('i64.sub', this.i64(0n), a[0]));
        return this.op('i32.sub', this.i32(64), this.op('i32.wrap_i64', this.op('i64.clz', low)));
      }
      case 'parity':
        return this.op('i32.and', this.op('i32.popcnt', a[0]), this.i32(1));
      case 'parity64':
        return this.op('i32.and', this.op('i32.wrap_i64', this.op('i64.popcnt', a[0])), this.i32(1));
      case 'clrsb':
        // the redundant sign bits: clz(x ^ (x >> 31)) - 1
        return this.op('i32.sub', this.op('i32.clz', this.op('i32.xor', a[0], this.op('i32.shr_s', a[0], this.i32(31)))), this.i32(1));
      case 'clrsb64': {
        const x = this.op('i64.xor', a[0], this.op('i64.shr_s', a[0], this.i64(63n)));
        return this.op('i32.sub', this.op('i32.wrap_i64', this.op('i64.clz', x)), this.i32(1));
      }
      case 'signbit':
        return this.op('i32.wrap_i64', this.op('i64.shr_u', this.op('i64.reinterpret_f64', a[0]), this.i64(63n)));
      case 'signbitf':
        return this.op('i32.shr_u', this.op('i32.reinterpret_f32', a[0]), this.i32(31));
      case 'isinf':
        return this.op('f64.eq', this.op('f64.abs', a[0]), b['f64.const'](0x7ff0000000000000n));
      case 'isinff':
        return this.op('f32.eq', this.op('f32.abs', a[0]), b['f32.const'](0x7f800000));
      case 'isnan':
      case 'isnanf':
        return this.op(`${e.name === 'isnan' ? 'f64' : 'f32'}.ne`, a[0], a[0]);
      case 'isfinite':
      case 'isfinitef':
      case 'isnormal':
      case 'isnormalf':
      case 'fpclassify':
      case 'fpclassifyf': {
        // |x| < inf: finite (NaN compares false); |x| >= the smallest normal: normal, or infinite
        const f = e.name.endsWith('f');
        const w = f ? 'f32' : 'f64';
        const x = a[a.length - 1];
        const abs = this.op(`${w}.abs`, x);
        const inf = f ? b['f32.const'](0x7f800000) : b['f64.const'](0x7ff0000000000000n);
        const minNormal = f ? b['f32.const'](0x00800000) : b['f64.const'](0x0010000000000000n);
        const finite = this.op(`${w}.lt`, abs, inf);
        if (e.name.startsWith('isfinite')) return finite;
        const normal = this.op('i32.and', finite, this.op(`${w}.ge`, abs, minNormal));
        if (e.name.startsWith('isnormal')) return normal;
        // fpclassify(FP_NAN, FP_INFINITE, FP_NORMAL, FP_SUBNORMAL, FP_ZERO, x)
        const zero = this.op(`${w}.eq`, x, f ? b['f32.const'](0) : b['f64.const'](0n));
        const isnan = this.op(`${w}.ne`, x, x);
        const sub = b.select(a[4], a[3], zero);
        const fin = b.select(a[2], sub, normal);
        const notnan = b.select(fin, a[1], finite);
        return b.select(a[0], notnan, isnan);
      }
      case 'isgreater':
      case 'isgreaterequal':
      case 'isless':
      case 'islessequal':
      case 'islessgreater':
      case 'isunordered': {
        const w = wt(e.args[0].type);
        if (e.name === 'isunordered') return this.op('i32.or', this.op(`${w}.ne`, a[0], a[0]), this.op(`${w}.ne`, a[1], a[1]));
        if (e.name === 'islessgreater') return this.op('i32.or', this.op(`${w}.lt`, a[0], a[1]), this.op(`${w}.gt`, a[0], a[1]));
        const op = { isgreater: 'gt', isgreaterequal: 'ge', isless: 'lt', islessequal: 'le' }[e.name as 'isless'];
        return this.op(`${w}.${op}`, a[0], a[1]);
      }
      case 'alloca': {
        // below the stack pointer, 16-aligned; the function's frame (forced here) restores the stack pointer when it
        // returns, which frees the block
        // The block has 16 bytes below it and at least 16 above it that are no one's: mid's interpreter checks
        // `inbounds` against the slots it knows, and a block (an unknown object) that starts where a callee's slot
        // ends, or ends where this frame's last slot starts, would make an address at that edge ambiguous.
        this.frameForced = true;
        const sp = this.op('i32.and', this.op('i32.sub', this.globalGet(G_SP), this.op('i32.add', a[0], this.i32(47))), this.i32(-16));
        this.globalSet(G_SP, sp);
        return this.ptrAdd(sp, this.i32(16), true);
      }
      case 'frame_address':
        return this.toPtr(this.globalGet(G_SP));
      case 'trap':
        b.unreachable();
        return null;
      // markers for mid's specializer (CTK-045), which removes them
      case 'ctk_specialize_on':
        b['spec.key'](a[0]);
        return null;
      case 'ctk_assume_constant':
        b['spec.const'](a[0], a[1]);
        return null;
      case 'ctk_assume_private':
        b['spec.private'](a[0], a[1]);
        return null;
      case 'memory.size':
        return b['memory.size']();
      case 'memory.grow':
        return b['memory.grow'](a[0]);
      case 'memcpy':
      case 'memmove':
        b['memory.copy'](a[0], a[1], a[2]);
        return a[0];
      case 'memset':
        b['memory.fill'](a[0], a[1], a[2]);
        return a[0];
    }
    return fail(e.pos, `unsupported builtin '${e.name}'`);
  },
};

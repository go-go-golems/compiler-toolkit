// builtins.ts — Sema's builtins (a part of the `Sema` class, attached in sema.ts): GCC's `__builtin_*` functions,
// each typed here and turned into a typed node the lowering knows (a `builtin`), a constant, or a call of the C
// library; the library functions GCC also knows as builtins (LIB_BUILTINS), declared when the program has not; the
// checked arithmetic of __builtin_{add,sub,mul}_overflow, which calls the library's helper.

import { fail } from '../diag.ts';
import type { Pos } from '../diag.ts';
import type { Expr } from '../front/ast.ts';
import {
  SIZE_T, T, complexOf, isComplex, commonType, intOf, isArith, isFloat, isInteger, ptr, sizeOf, typeStr, unqual,
  quietNaN, fnType, VOIDP,
} from './types.ts';
import type { CType } from './types.ts';
import type { TExpr } from './tast.ts';
import { constValue } from './const.ts';
import type { Sema } from './sema.ts';

const CHARP = ptr(T.char);

/**
 * library functions GCC also knows as __builtin_NAME: a call of the builtin calls the library's function, declared
 * with this type when the program has not declared it
 */
const LIB_BUILTINS: Record<string, CType & { k: 'func' }> = {
  abort: fnType(T.void, []),
  exit: fnType(T.void, [T.int]),
  abs: fnType(T.int, [T.int]),
  labs: fnType(T.long, [T.long]),
  llabs: fnType(T.llong, [T.llong]),
  malloc: fnType(VOIDP, [SIZE_T]),
  calloc: fnType(VOIDP, [SIZE_T, SIZE_T]),
  realloc: fnType(VOIDP, [VOIDP, SIZE_T]),
  free: fnType(T.void, [VOIDP]),
  memcmp: fnType(T.int, [VOIDP, VOIDP, SIZE_T]),
  memchr: fnType(VOIDP, [VOIDP, T.int, SIZE_T]),
  strlen: fnType(SIZE_T, [CHARP]),
  strcmp: fnType(T.int, [CHARP, CHARP]),
  strncmp: fnType(T.int, [CHARP, CHARP, SIZE_T]),
  strcpy: fnType(CHARP, [CHARP, CHARP]),
  strncpy: fnType(CHARP, [CHARP, CHARP, SIZE_T]),
  strcat: fnType(CHARP, [CHARP, CHARP]),
  strncat: fnType(CHARP, [CHARP, CHARP, SIZE_T]),
  strchr: fnType(CHARP, [CHARP, T.int]),
  strrchr: fnType(CHARP, [CHARP, T.int]),
  strstr: fnType(CHARP, [CHARP, CHARP]),
  printf: fnType(T.int, [CHARP], true),
  sprintf: fnType(T.int, [CHARP, CHARP], true),
  snprintf: fnType(T.int, [CHARP, SIZE_T, CHARP], true),
  puts: fnType(T.int, [CHARP]),
  putchar: fnType(T.int, [T.int]),
};

/** the C library's helper behind __builtin_{add,sub,mul}_overflow (libc/overlay/src/overflow.c) */
const OVERFLOW_FN = fnType(T.int, [T.int, T.ullong, T.int, T.ullong, T.int, VOIDP, T.int, T.int]);

export const builtinMethods = {
  /** __builtin_{add,sub,mul}_overflow(_p): a op b exactly, stored (converted) through res; 1 when it did not fit */
  overflow(this: Sema, name: string, a: TExpr, b: TExpr, res0: TExpr | null, testType: CType | null, pos: Pos): TExpr {
    if (!isInteger(a.type) || !isInteger(b.type)) fail(pos, `operands of ${name} must be integers`);
    let res: TExpr, rt: CType;
    if (testType) {
      rt = testType;
      res = { k: 'cast', e: { k: 'int', value: 0n, type: T.int, pos }, type: VOIDP, pos };
    } else {
      res = res0!;
      if (res.type.k !== 'ptr') return fail(pos, `the third argument of ${name} must be a pointer to an integer`);
      rt = res.type.to;
    }
    if (!isInteger(rt) || (rt.k === 'int' && rt.kind === 'bool') || rt.k === 'enum') fail(pos, `the result of ${name} must be a (non-bool, non-enum) integer`);
    const op = name.includes('add') ? 0 : name.includes('sub') ? 1 : 2;
    const int = (v: number): TExpr => ({ k: 'int', value: BigInt(v), type: T.int, pos });
    const signed = (t: CType) => (intOf(t).signed ? 1 : 0);
    return this.libCall(
      '__ctk_overflow',
      [int(op), this.convert(a, T.ullong), int(signed(a.type)), this.convert(b, T.ullong), int(signed(b.type)), res, int(sizeOf(rt)), int(signed(rt))],
      pos,
      OVERFLOW_FN,
    );
  },

  builtin(this: Sema, name: string, args: Expr[], pos: Pos): TExpr | null {
    const n = (k: number) => {
      if (args.length !== k) fail(pos, `too ${args.length < k ? 'few' : 'many'} arguments to function call, expected ${k}, have ${args.length}`);
    };
    const val = (i: number, t: CType) => this.convert(this.value(args[i]), t);
    const mk = (b: string, as: TExpr[], type: CType): TExpr => ({ k: 'builtin', name: b, args: as, type, pos });
    // GCC's __sync builtins (musl's a_cas on wasm32): a module has one thread, so each is the plain operation, on an
    // integer or a pointer (a pointer is operated on as unsigned long); `_N` suffixes (`__sync_fetch_and_add_4`) too
    const sync = /^__sync_(val_compare_and_swap|bool_compare_and_swap|lock_test_and_set|lock_release|synchronize|fetch_and_(?:add|sub|or|and|xor|nand)|(?:add|sub|or|and|xor|nand)_and_fetch)(?:_[1248])?$/.exec(name);
    if (sync) {
      const what = sync[1];
      if (what === 'synchronize') {
        n(0);
        return { k: 'cast', e: { k: 'int', value: 0n, type: T.int, pos }, type: T.void, pos };
      }
      n(what === 'lock_release' ? 1 : what.endsWith('compare_and_swap') ? 3 : 2);
      const p = this.value(args[0]);
      const to = p.type.k === 'ptr' ? unqual(p.type.to) : null;
      if (!to || !(isInteger(to) || to.k === 'ptr')) return fail(pos, `the first argument of '${name}' must be a pointer to an integer or a pointer`);
      const t = to.k === 'ptr' ? T.ulong : to;
      const pp = to.k === 'ptr' ? this.convert(p, ptr(T.ulong)) : p;
      const back = (e: TExpr): TExpr => (to.k === 'ptr' ? this.convert(e, to) : e);
      if (what === 'lock_release') return mk('sync_release', [pp], T.void);
      if (what === 'val_compare_and_swap') return back(mk('sync_cas', [pp, val(1, t), val(2, t)], t));
      if (what === 'bool_compare_and_swap') return mk('sync_bool_cas', [pp, val(1, t), val(2, t)], T.int);
      if (what === 'lock_test_and_set') return back(mk('sync_fetch_xchg', [pp, val(1, t)], t));
      const [, fetchFirst, op] = /^(fetch_and_)?(\w+?)(?:_and_fetch)?$/.exec(what)!;
      return back(mk(fetchFirst ? `sync_fetch_${op}` : `sync_${op}_fetch`, [pp, val(1, t)], t));
    }
    switch (name) {
      case '__builtin_va_start': {
        if (!this.fn || !(this.fn.sym.type as CType & { k: 'func' }).variadic) fail(pos, "'va_start' used in function with fixed arguments");
        const ap = this.expr(args[0]);
        if (args[1]) this.expr(args[1]);
        return { k: 'va_start', ap, type: T.void, pos };
      }
      case '__builtin_va_end':
        n(1);
        return { k: 'cast', e: this.value(args[0]), type: T.void, pos };
      case '__builtin_va_copy':
        n(2);
        return { k: 'va_copy', d: this.expr(args[0]), s: this.value(args[1]), type: T.void, pos };
      case '__builtin_sqrt':
      case '__builtin_fabs':
      case '__builtin_floor':
      case '__builtin_ceil':
      case '__builtin_trunc':
      case '__builtin_nearbyint':
      case '__builtin_rint':
        n(1);
        return mk(name.slice(10), [val(0, T.double)], T.double);
      // long double is double
      case '__builtin_sqrtl':
      case '__builtin_fabsl':
      case '__builtin_floorl':
      case '__builtin_ceill':
      case '__builtin_truncl':
      case '__builtin_nearbyintl':
      case '__builtin_rintl':
        n(1);
        return mk(name.slice(10, -1), [val(0, T.double)], T.double);
      case '__builtin_sqrtf':
      case '__builtin_fabsf':
      case '__builtin_floorf':
      case '__builtin_ceilf':
      case '__builtin_truncf':
      case '__builtin_nearbyintf':
      case '__builtin_rintf':
        n(1);
        return mk(name.slice(10, -1), [val(0, T.float)], T.float);
      case '__builtin_copysign':
      case '__builtin_copysignl':
        n(2);
        return mk('copysign', [val(0, T.double), val(1, T.double)], T.double);
      case '__builtin_copysignf':
        n(2);
        return mk('copysign', [val(0, T.float), val(1, T.float)], T.float);
      case '__builtin_wasm_min_f32':
      case '__builtin_wasm_max_f32':
        // Wasm's min and max (IEEE 754-2019 minimum, maximum: NaN if either is NaN), not C's fmin and fmax
        n(2);
        return mk(name.slice(15, 18) === 'min' ? 'fmin' : 'fmax', [val(0, T.float), val(1, T.float)], T.float);
      case '__builtin_wasm_min_f64':
      case '__builtin_wasm_max_f64':
        n(2);
        return mk(name.slice(15, 18) === 'min' ? 'fmin' : 'fmax', [val(0, T.double), val(1, T.double)], T.double);
      case '__builtin_isfinite':
      case '__builtin_isnormal': {
        // type-generic: a float is not converted to double
        n(1);
        const v = this.value(args[0]);
        if (!isArith(v.type)) fail(pos, `argument of ${name} must be a floating type`);
        const f = v.type.k === 'float' && v.type.kind === 'float';
        return mk(name.slice(10) + (f ? 'f' : ''), [this.convert(v, f ? T.float : T.double)], T.int);
      }
      case '__builtin_fpclassify': {
        // (FP_NAN, FP_INFINITE, FP_NORMAL, FP_SUBNORMAL, FP_ZERO, x): the class's value
        n(6);
        const v = this.value(args[5]);
        if (!isArith(v.type)) fail(pos, `argument of ${name} must be a floating type`);
        const f = v.type.k === 'float' && v.type.kind === 'float';
        return mk(f ? 'fpclassifyf' : 'fpclassify', [...[0, 1, 2, 3, 4].map(i => val(i, T.int)), this.convert(v, f ? T.float : T.double)], T.int);
      }
      case '__builtin_isgreater':
      case '__builtin_isgreaterequal':
      case '__builtin_isless':
      case '__builtin_islessequal':
      case '__builtin_islessgreater':
      case '__builtin_isunordered': {
        // the comparisons that are quiet on NaN (in wasm every comparison is): in the arguments' common type
        n(2);
        const x = this.value(args[0]),
          y = this.value(args[1]);
        if (!isArith(x.type) || !isArith(y.type)) fail(pos, `arguments of ${name} must be floating types`);
        const ct = commonType(x.type, y.type);
        const ft = isFloat(ct) ? ct : T.double;
        return mk(name.slice(10), [this.convert(x, ft), this.convert(y, ft)], T.int);
      }
      case '__builtin_creal':
      case '__builtin_crealf':
      case '__builtin_creall':
      case '__builtin_cimag':
      case '__builtin_cimagf':
      case '__builtin_cimagl': {
        // the part of the argument converted to the builtin's complex type (as calling creal would)
        n(1);
        const pt = name.endsWith('f') ? T.float : name.endsWith('l') ? T.ldouble : T.double;
        const z = this.convert(this.value(args[0]), complexOf(pt));
        return { k: 'cplx', op: name.includes('real') ? 'real' : 'imag', args: [z], type: pt, pos };
      }
      case '__builtin_complex': {
        // GCC's: a complex value from two parts of one floating type
        n(2);
        const re = this.value(args[0]),
          im = this.value(args[1]);
        if (!isFloat(re.type) || unqual(re.type) !== unqual(im.type)) fail(pos, '__builtin_complex needs two arguments of the same floating type');
        return { k: 'cplx', op: 'make', args: [re, im], type: complexOf(unqual(re.type)), pos };
      }
      // the specializer's annotations (include/ctk/specialize.h; mid's spec.key, spec.const, spec.private, CTK-045)
      case '__builtin_ctk_specialize_on': {
        n(1);
        const x = this.value(args[0]);
        if (!isInteger(x.type) && x.type.k !== 'ptr') fail(pos, `the key of ctk_specialize_on must be an integer or a pointer, not '${typeStr(x.type)}'`);
        return mk('ctk_specialize_on', [x], T.void);
      }
      case '__builtin_ctk_assume_constant':
      case '__builtin_ctk_assume_private': {
        n(2);
        const p = this.value(args[0]);
        if (p.type.k !== 'ptr') fail(pos, `the first argument of ${name.slice(10)} must be a pointer, not '${typeStr(p.type)}'`);
        return mk(name.slice(10), [this.convert(p, VOIDP), val(1, SIZE_T)], T.void);
      }
      case '__builtin_flt_rounds':
        // FLT_ROUNDS: WebAssembly rounds to nearest, and has no other mode
        n(0);
        return { k: 'int', value: 1n, type: T.int, pos };
      case '__builtin_assume':
        // a fact for the optimizer, not evaluated (clang)
        n(1);
        this.value(args[0]);
        return { k: 'cast', e: { k: 'int', value: 0n, type: T.int, pos }, type: T.void, pos };
      case '__builtin_fmin':
      case '__builtin_fmax':
        n(2);
        return mk(name.slice(10), [val(0, T.double), val(1, T.double)], T.double);
      case '__builtin_clz':
      case '__builtin_ctz':
      case '__builtin_popcount':
        n(1);
        return mk(name.slice(10), [val(0, T.uint)], T.int);
      case '__builtin_clzl':
      case '__builtin_ctzl':
      case '__builtin_popcountl':
        n(1);
        return mk(name.slice(10, -1), [val(0, T.ulong)], T.int);
      case '__builtin_clzll':
      case '__builtin_ctzll':
      case '__builtin_popcountll':
        n(1);
        return mk(name.slice(10, -2) + '64', [val(0, T.ullong)], T.int);
      case '__builtin_bswap16':
        n(1);
        return mk('bswap16', [val(0, T.ushort)], T.ushort);
      case '__builtin_bswap32':
        n(1);
        return mk('bswap32', [val(0, T.uint)], T.uint);
      case '__builtin_bswap64':
        n(1);
        return mk('bswap64', [val(0, T.ullong)], T.ullong);
      case '__builtin_expect':
        n(2);
        this.value(args[1]);
        return this.value(args[0]);
      case '__builtin_assume_aligned':
        return this.value(args[0]);
      case '__builtin_unreachable':
      case '__builtin_trap':
        n(0);
        return mk('trap', [], T.void);
      case '__builtin_setjmp': {
        // setjmp.h's setjmp (and GCC's builtin, whose buffer of 5 words holds ctk-c's jmp_buf): codegen makes its
        // statement's rest a landing site of the basic-block scheme, so the function uses that scheme
        n(1);
        if (!this.fn) return fail(pos, 'setjmp outside a function');
        const env = this.value(args[0]);
        if (env.type.k !== 'ptr') fail(pos, `the argument of setjmp must be a jmp_buf (a pointer), not '${typeStr(env.type)}'`);
        this.fn.needsCfg = true;
        return mk('setjmp', [this.convert(env, VOIDP)], T.int);
      }
      case '__builtin_longjmp': {
        // the library's longjmp, and GCC's builtin (whose value must be 1; any value is taken here)
        n(2);
        const env = this.value(args[0]);
        if (env.type.k !== 'ptr') fail(pos, `the first argument of longjmp must be a jmp_buf (a pointer), not '${typeStr(env.type)}'`);
        return mk('longjmp', [this.convert(env, VOIDP), val(1, T.int)], T.void);
      }
      case '__builtin_abort':
        n(0);
        return this.opts.hosted ? this.libCall('abort', [], pos) : mk('trap', [], T.void);
      case '__builtin_prefetch':
        // (address, rw, locality): the address is evaluated, nothing is fetched
        if (args.length < 1 || args.length > 3) fail(pos, `__builtin_prefetch takes 1 to 3 arguments, have ${args.length}`);
        for (const a of args.slice(1)) if (!constValue(this.value(a))) fail(a.pos ?? pos, 'the arguments of __builtin_prefetch after the first must be constants');
        return { k: 'cast', e: this.value(args[0]), type: T.void, pos };
      case '__builtin_ffs':
      case '__builtin_ffsl':
        n(1);
        return mk('ffs', [val(0, T.int)], T.int);
      case '__builtin_ffsll':
        n(1);
        return mk('ffs64', [val(0, T.llong)], T.int);
      case '__builtin_parity':
      case '__builtin_parityl':
        n(1);
        return mk('parity', [val(0, T.uint)], T.int);
      case '__builtin_parityll':
        n(1);
        return mk('parity64', [val(0, T.ullong)], T.int);
      case '__builtin_clrsb':
      case '__builtin_clrsbl':
        n(1);
        return mk('clrsb', [val(0, T.int)], T.int);
      case '__builtin_clrsbll':
        n(1);
        return mk('clrsb64', [val(0, T.llong)], T.int);
      case '__builtin_signbit':
      case '__builtin_signbitf':
      case '__builtin_signbitl':
      case '__builtin_isinf':
      case '__builtin_isinff':
      case '__builtin_isinfl':
      case '__builtin_isnan':
      case '__builtin_isnanf':
      case '__builtin_isnanl': {
        // type-generic (as GCC's): a float argument is not converted to double
        n(1);
        const v = this.value(args[0]);
        if (!isArith(v.type)) fail(pos, `argument of ${name} must be a floating type`);
        const f = v.type.k === 'float' && v.type.kind === 'float';
        const op = /^(signbit|isinf|isnan)/.exec(name.slice(10))![1];
        return mk(f ? `${op}f` : op, [this.convert(v, f ? T.float : T.double)], T.int);
      }
      case '__builtin_alloca':
        n(1);
        return mk('alloca', [val(0, SIZE_T)], VOIDP);
      case '__builtin_frame_address': {
        // level 0 only: the function's place on the shadow stack (the stack pointer, which its frame and its allocas
        // are below). QuickJS compares it with a limit to stop deep recursion (CONFIG_STACK_CHECK)
        n(1);
        const c = constValue(this.value(args[0]));
        if (!c || c.k !== 'int' || c.v !== 0n) fail(args[0].pos ?? pos, '__builtin_frame_address supports only level 0');
        return mk('frame_address', [], VOIDP);
      }
      case '__builtin_classify_type': {
        // GCC's type classes (typeclass.h) of the argument's type, after array and function decay; not evaluated
        n(1);
        const t = this.value(args[0]).type;
        const cls =
          t.k === 'void' ? 0 : t.k === 'enum' ? 3 : t.k === 'int' ? (t.kind === 'bool' ? 4 : 1) : t.k === 'ptr' ? 5 : t.k === 'float' ? 8
          : isComplex(t) ? 9 : t.k === 'struct' ? (t.s.union ? 13 : 12) : -1;
        return { k: 'int', value: BigInt(cls), type: T.int, pos };
      }
      case '__builtin_choose_expr': {
        n(3);
        const c = constValue(this.value(args[0]));
        if (!c || c.k !== 'int') return fail(pos, '__builtin_choose_expr needs an integer constant expression as its first argument');
        return this.expr(args[c.v !== 0n ? 1 : 2]);
      }
      case '__builtin_sadd_overflow':
      case '__builtin_saddl_overflow':
      case '__builtin_saddll_overflow':
      case '__builtin_uadd_overflow':
      case '__builtin_uaddl_overflow':
      case '__builtin_uaddll_overflow':
      case '__builtin_ssub_overflow':
      case '__builtin_ssubl_overflow':
      case '__builtin_ssubll_overflow':
      case '__builtin_usub_overflow':
      case '__builtin_usubl_overflow':
      case '__builtin_usubll_overflow':
      case '__builtin_smul_overflow':
      case '__builtin_smull_overflow':
      case '__builtin_smulll_overflow':
      case '__builtin_umul_overflow':
      case '__builtin_umull_overflow':
      case '__builtin_umulll_overflow': {
        // the typed forms: their operands converted to the type their name says, then the generic builtin
        n(3);
        const m = /^__builtin_([su])(add|sub|mul)(l{0,2})_overflow$/.exec(name)!;
        const ty = m[3] === '' ? (m[1] === 's' ? 'int' : 'uint') : m[3] === 'l' ? (m[1] === 's' ? 'long' : 'ulong') : m[1] === 's' ? 'llong' : 'ullong';
        const t = (T as unknown as Record<string, CType>)[ty];
        return this.overflow(name, this.convert(this.value(args[0]), t), this.convert(this.value(args[1]), t), this.value(args[2]), null, pos);
      }
      case '__builtin_add_overflow':
      case '__builtin_sub_overflow':
      case '__builtin_mul_overflow':
      case '__builtin_add_overflow_p':
      case '__builtin_sub_overflow_p':
      case '__builtin_mul_overflow_p': {
        // the exact result of a op b, stored (converted) through the third argument; 1 when it did not fit. The _p
        // forms only test, with the third argument's type. A library helper does the arithmetic (128-bit for mul).
        n(3);
        const testOnly = name.endsWith('_p');
        return this.overflow(name, this.value(args[0]), this.value(args[1]), testOnly ? null : this.value(args[2]), testOnly ? this.value(args[2]).type : null, pos);
      }
      case '__builtin_inf':
      case '__builtin_huge_val':
      case '__builtin_infl':
      case '__builtin_huge_vall':
        return { k: 'float', value: Infinity, type: T.double, pos };
      case '__builtin_inff':
      case '__builtin_huge_valf':
        return { k: 'float', value: Infinity, type: T.float, pos };
      case '__builtin_nan':
      case '__builtin_nanl':
        return { k: 'float', value: quietNaN(false), type: T.double, pos };
      case '__builtin_nanf':
        return { k: 'float', value: quietNaN(false), type: T.float, pos };
      case '__builtin_memcpy':
      case '__builtin_memmove':
      case '__builtin_memset': {
        n(3);
        const vp = ptr(T.void);
        const as = [val(0, vp), name === '__builtin_memset' ? val(1, T.int) : val(1, vp), val(2, SIZE_T)];
        return mk(name.slice(10), as, vp);
      }
      case '__builtin_wasm_memory_size': {
        n(1);
        const c = constValue(this.value(args[0]));
        if (!c || c.k !== 'int' || c.v !== 0n) fail(pos, 'the memory index of __builtin_wasm_memory_size must be 0');
        return mk('memory.size', [], SIZE_T);
      }
      case '__builtin_wasm_memory_grow': {
        n(2);
        const c = constValue(this.value(args[0]));
        if (!c || c.k !== 'int' || c.v !== 0n) fail(pos, 'the memory index of __builtin_wasm_memory_grow must be 0');
        return mk('memory.grow', [val(1, SIZE_T)], SIZE_T);
      }
      case '__builtin_constant_p': {
        // a constant value, or a string literal's address; not the address of an object (GCC: known at link time)
        n(1);
        const c = constValue(this.value(args[0]));
        return { k: 'int', value: c && (c.k !== 'addr' || (c.str && !c.sym)) ? 1n : 0n, type: T.int, pos };
      }
      case '__builtin_types_compatible_p':
        return null;
    }
    const lib = name.startsWith('__builtin_') ? name.slice(10) : '';
    if (Object.hasOwn(LIB_BUILTINS, lib)) {
      const s = this.lookup(lib);
      if (s && s.kind !== 'func') fail(pos, `${name} calls the library function '${lib}', which is declared here as something else`);
      if (!s) this.declareFunc(lib, LIB_BUILTINS[lib], pos, false, []);
      return this.call({ k: 'call', f: { k: 'ident', name: lib, pos }, args, pos }, pos);
    }
    return null;
  },

  /** a call of a library function with typed arguments (declared with `type` when the program has not declared it) */
  libCall(this: Sema, name: string, args: TExpr[], pos: Pos, type: CType & { k: 'func' } = LIB_BUILTINS[name]): TExpr {
    let s = this.lookup(name);
    if (s && s.kind !== 'func') fail(pos, `'${name}' is needed as a library function but is declared as something else`);
    if (!s) s = this.declareFunc(name, type, pos, false, []);
    const ft = s.type as CType & { k: 'func' };
    const f: TExpr = { k: 'decay', e: { k: 'var', sym: s, type: s.type, pos }, type: ptr(s.type), pos };
    const as = args.map((a, i) => (ft.proto && i < ft.params.length ? this.convert(a, ft.params[i]) : this.defaultPromote(a)));
    return { k: 'call', f, args: as, ft, sym: s, type: ft.ret, pos };
  },
};

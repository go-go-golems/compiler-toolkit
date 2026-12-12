// images.ts — a program's functions as C for the specializer (CTK-JS-020 design-doc/01 §6.1, §11.2): per function an
// image (its relocated bytecode and the header fields the interpreter reads, static constant data) and a stub (a
// function that calls the interpreter, js_call_bytecode, with the image: the call CTK-045's specializeMid replaces),
// the table of images sorted by hash for the binding at run time (c/ctk-qjs-bind.c), and the program's bytecode.
// The file is included into quickjs.c's translation unit (quickjs/quickjs-qjs.c with CTK_QJS_PROGRAM), because
// js_call_bytecode is static there.
//
// Only functions in the subset get a stub (design-doc/01 §11.2 step 3): a normal function (no generator or
// async), no local captured by a closure, and only the opcodes below. Every other function is interpreted, and
// `supported` says why.

import { codeOf, decode } from './bytecode.ts';
import type { DumpedFunction, OpInfo } from './bytecode.ts';

/**
 * The opcodes a stubbed function may have: constants, locals and arguments, stack shuffles, arithmetic and comparisons,
 * branches, returns, calls (through JS_CallInternal), and variables, properties and objects through the runtime. Not in
 * it: exception handlers, iteration, generators, classes, `arguments`, rest and spread.
 * None of them creates a closure over the frame, an arguments object, a catch marker or a generator state, so a stubbed
 * function's frame record never needs a pointer into its private block (the patch's image path stores NULL there).
 */
export const SUBSET: ReadonlySet<string> = new Set([
  // constants
  'push_i32', 'push_minus1', 'push_0', 'push_1', 'push_2', 'push_3', 'push_4', 'push_5', 'push_6', 'push_7', 'push_i8',
  'push_i16', 'push_const', 'push_const8', 'push_atom_value', 'push_empty_string', 'undefined', 'null', 'push_true',
  'push_false',
  // locals and arguments
  'get_loc', 'put_loc', 'set_loc', 'get_loc8', 'put_loc8', 'set_loc8', 'get_loc0', 'get_loc1', 'get_loc2', 'get_loc3',
  'put_loc0', 'put_loc1', 'put_loc2', 'put_loc3', 'set_loc0', 'set_loc1', 'set_loc2', 'set_loc3', 'get_loc_check',
  'put_loc_check', 'set_loc_check', 'put_loc_check_init', 'set_loc_uninitialized', 'get_arg', 'put_arg', 'set_arg',
  'get_arg0', 'get_arg1', 'get_arg2', 'get_arg3', 'put_arg0', 'put_arg1', 'put_arg2', 'put_arg3', 'set_arg0', 'set_arg1',
  'set_arg2', 'set_arg3',
  // the stack
  'drop', 'nip', 'dup', 'dup1', 'dup2', 'swap', 'nop',
  // arithmetic and comparison
  'add', 'sub', 'mul', 'div', 'mod', 'neg', 'plus', 'inc', 'dec', 'post_inc', 'post_dec', 'inc_loc', 'dec_loc', 'add_loc',
  'lt', 'lte', 'gt', 'gte', 'eq', 'neq', 'strict_eq', 'strict_neq', 'and', 'or', 'xor', 'shl', 'sar', 'shr', 'not', 'lnot',
  // control
  'goto', 'goto8', 'goto16', 'if_true', 'if_false', 'if_true8', 'if_false8', 'return', 'return_undef',
  // calls, globals and properties: runtime calls with the stack below them written to memory around the call
  'call', 'call0', 'call1', 'call2', 'call3', 'call_method', 'get_var', 'get_var_undef', 'get_field', 'get_field2',
  'get_length', 'tail_call', 'tail_call_method', 'call_constructor', 'put_var', 'put_var_init', 'put_field',
  'get_array_el', 'get_array_el2', 'put_array_el', 'throw',
  // the variables of the enclosing functions, and closures over them (a function whose own locals are captured has
  // var_ref_count > 0 and no stub)
  'get_var_ref', 'put_var_ref', 'set_var_ref', 'get_var_ref0', 'get_var_ref1', 'get_var_ref2', 'get_var_ref3',
  'put_var_ref0', 'put_var_ref1', 'put_var_ref2', 'put_var_ref3', 'set_var_ref0', 'set_var_ref1', 'set_var_ref2',
  'set_var_ref3', 'get_var_ref_check', 'put_var_ref_check', 'put_var_ref_check_init', 'fclosure', 'fclosure8',
  // operations that are one runtime call
  'push_this', 'object', 'array_from', 'define_field', 'typeof', 'typeof_is_function', 'typeof_is_undefined',
  'is_undefined', 'is_null', 'is_undefined_or_null', 'instanceof', 'in', 'delete', 'pow', 'insert2', 'insert3', 'insert4',
  'perm3', 'perm4', 'perm5',
]);

/** why a function gets no stub, or null when it gets one */
export function unsupported(fn: DumpedFunction, ops: OpInfo[]): string | null {
  if (fn.func_kind !== 0) return 'a generator or async function';
  if (fn.var_ref_count !== 0) return 'a closure captures one of its locals';
  const bad = new Set<string>();
  for (const i of decode(codeOf(fn), ops)) if (!SUBSET.has(i.op.name)) bad.add(i.op.name);
  return bad.size ? `opcodes outside the subset: ${[...bad].sort().join(', ')}` : null;
}

/** FNV-1a over the bytecode: the same as ctk_hash (c/ctk-qjs-bind.c) */
export function ctkHash(code: Uint8Array): number {
  let h = 2166136261;
  for (const b of code) h = Math.imul(h ^ b, 16777619) >>> 0;
  return h >>> 0;
}

const bytes = (b: Uint8Array): string => {
  const out: string[] = [];
  for (let i = 0; i < b.length; i += 24) out.push('  ' + Array.from(b.subarray(i, i + 24), x => `0x${x.toString(16).padStart(2, '0')}`).join(', '));
  return out.join(',\n');
};

/** the program's C: images and stubs of `stubbed` (function ids), the image table, the program's bytecode */
export function programC(name: string, bytecode: Uint8Array, fns: DumpedFunction[], stubbed: ReadonlySet<number>): string {
  const lines = [
    `/* ${name}: a program built by apps/qjs (src/images.ts). Included into quickjs.c's translation unit. */`,
    '',
  ];
  const images: { id: number; hash: number }[] = [];
  for (const fn of fns) {
    if (!stubbed.has(fn.id)) continue;
    const code = codeOf(fn);
    const hash = ctkHash(code);
    images.push({ id: fn.id, hash });
    lines.push(
      `/* #${fn.id} ${fn.name || '<anonymous>'}: ${fn.arg_count} args, ${fn.var_count} locals, stack ${fn.stack_size} */`,
      `static const uint8_t qjs_code_${fn.id}[${code.length}] = {\n${bytes(code)}\n};`,
      `static JSValue qjs_stub_${fn.id}(JSContext *ctx, JSValueConst f, JSValueConst t, JSValueConst nt, int argc, JSValue *argv, int flags);`,
      `static const CtkImage qjs_img_${fn.id} = { qjs_code_${fn.id}, ${code.length}, 0x${hash.toString(16)}u, ${fn.arg_count}, ${fn.var_count}, ${fn.stack_size}, ${fn.var_ref_count}, ${fn.func_kind}, ${fn.js_mode}, qjs_stub_${fn.id} };`,
      `static JSValue qjs_stub_${fn.id}(JSContext *ctx, JSValueConst f, JSValueConst t, JSValueConst nt, int argc, JSValue *argv, int flags)`,
      `{`,
      `    return js_call_bytecode(ctx, f, t, nt, argc, argv, flags, &qjs_img_${fn.id});`,
      `}`,
      '',
    );
  }
  images.sort((a, b) => a.hash - b.hash || a.id - b.id);
  lines.push(
    `const CtkImage *const ctk_images[${Math.max(1, images.length)}] = { ${images.length ? images.map(i => `&qjs_img_${i.id}`).join(', ') : '0'} };`,
    `const uint32_t ctk_image_count = ${images.length};`,
    `const uint8_t qjs_program[${bytecode.length}] = {\n${bytes(bytecode)}\n};`,
    `const uint32_t qjs_program_size = ${bytecode.length};`,
    '',
  );
  return lines.join('\n');
}

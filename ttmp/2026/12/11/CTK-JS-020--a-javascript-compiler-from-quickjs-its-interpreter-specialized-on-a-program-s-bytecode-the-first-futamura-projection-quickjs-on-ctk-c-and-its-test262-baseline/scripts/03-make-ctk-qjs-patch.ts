// 03-make-ctk-qjs-patch.ts — writes apps/qjs/quickjs/ctk-qjs.patch from QuickJS 2026-06-04's pristine quickjs.c: each
// edit below must match exactly once, so a release whose text moved fails here instead of patching the wrong place.
// The patch is the artifact (fetchProject applies it); this script is how it is made and reviewed (design-doc/01 §6,
// §7: js_call_bytecode with an image, the annotations, the binding hook).
//
// usage (from the worktree root): node ttmp/…/scripts/03-make-ctk-qjs-patch.ts
//   reads  $CTK_THIRD_PARTY/quickjs-2026-06-04/quickjs-2026-06-04/quickjs.c (apps/c's unpatched extraction)
//   writes apps/qjs/quickjs/ctk-qjs.patch

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = process.cwd();
const tp = process.env['CTK_THIRD_PARTY'] || join(root, '..', '_third_party');
const pristine = readFileSync(join(tp, 'quickjs-2026-06-04', 'quickjs-2026-06-04', 'quickjs.c'), 'utf8');

let s = pristine;
const edit = (what: string, from: string, to: string): void => {
  const n = s.split(from).length - 1;
  if (n !== 1) throw new Error(`${what}: the text occurs ${n} times`);
  s = s.replace(from, () => to);
};

// 1. the annotations and the image type
edit('include', '#include "dtoa.h"\n', '#include "dtoa.h"\n/* ctk-qjs (apps/qjs): the specialization annotations and the image of a function (CTK-JS-020) */\n#include "ctk-qjs.h"\n');

// 2. a function's compiled code, bound at creation (design-doc/01 §7.1)
edit(
  'ctk_code field',
  '    JSContext *realm; /* function realm */\n    JSValue *cpool; /* constant pool (self pointer) */',
  '    JSContext *realm; /* function realm */\n    CtkCallFn ctk_code; /* ctk-qjs: the stub compiled for this bytecode, or NULL (ctk_bind) */\n    JSValue *cpool; /* constant pool (self pointer) */',
);

// 3. JS_CallInternal becomes a wrapper of js_call_bytecode, which has one more parameter: the image (design-doc/01 §6.2)
edit(
  'the interpreter, renamed',
  `/* argv[] is modified if (flags & JS_CALL_FLAG_COPY_ARGV) = 0. */
static JSValue JS_CallInternal(JSContext *caller_ctx, JSValueConst func_obj,
                               JSValueConst this_obj, JSValueConst new_target,
                               int argc, JSValue *argv, int flags)
{
    JSRuntime *rt = caller_ctx->rt;`,
  `static JSValue js_call_bytecode(JSContext *caller_ctx, JSValueConst func_obj,
                                JSValueConst this_obj, JSValueConst new_target,
                                int argc, JSValue *argv, int flags,
                                const CtkImage *img);

/* NULL, read through a volatile pointer: the interpreter's own calls are never a constant image to the specializer */
static const CtkImage *volatile ctk_no_image;

/* argv[] is modified if (flags & JS_CALL_FLAG_COPY_ARGV) = 0. */
static JSValue JS_CallInternal(JSContext *caller_ctx, JSValueConst func_obj,
                               JSValueConst this_obj, JSValueConst new_target,
                               int argc, JSValue *argv, int flags)
{
    return js_call_bytecode(caller_ctx, func_obj, this_obj, new_target, argc, argv, flags, ctk_no_image);
}

/* ctk-qjs (CTK-JS-020 design-doc/01 §6.2): the interpreter with one more parameter. img == NULL is the interpreter as it
   was; a function's stub passes its image, a constant, so that the specializer folds everything read from it: the
   frame's sizes, the bytecode (pc is the specialization key), the dispatch. */
static JSValue js_call_bytecode(JSContext *caller_ctx, JSValueConst func_obj,
                                JSValueConst this_obj, JSValueConst new_target,
                                int argc, JSValue *argv, int flags,
                                const CtkImage *img)
{
    JSRuntime *rt = caller_ctx->rt;
    int b_arg_count, b_var_count, b_stack_size, b_var_ref_count;`,
);

// 4. the prologue: what it reads of b comes from the image on the image path; the arguments are always copied there
//    (private: SSA values), and the frame record gets no pointer into the private block (the subset never needs one)
edit(
  'prologue',
  `    b = p->u.func.function_bytecode;

    if (unlikely(argc < b->arg_count || (flags & JS_CALL_FLAG_COPY_ARGV))) {
        arg_allocated_size = b->arg_count;
    } else {
        arg_allocated_size = 0;
    }

    alloca_size = sizeof(JSValue) * (arg_allocated_size + b->var_count +
                                     b->stack_size) +
        sizeof(JSVarRef *) * b->var_ref_count;
    if (js_check_stack_overflow(rt, alloca_size))
        return JS_ThrowStackOverflow(caller_ctx);

    sf->js_mode = b->js_mode;
    arg_buf = argv;
    sf->arg_count = argc;
    sf->cur_func = (JSValue)func_obj;
    var_refs = p->u.func.var_refs;

    local_buf = alloca(alloca_size);
    if (unlikely(arg_allocated_size)) {
        int n = min_int(argc, b->arg_count);
        arg_buf = local_buf;
        for(i = 0; i < n; i++)
            arg_buf[i] = JS_DupValue(caller_ctx, argv[i]);
        for(; i < b->arg_count; i++)
            arg_buf[i] = JS_UNDEFINED;
        sf->arg_count = b->arg_count;
    }
    var_buf = local_buf + arg_allocated_size;
    sf->var_buf = var_buf;
    sf->arg_buf = arg_buf;

    for(i = 0; i < b->var_count; i++)
        var_buf[i] = JS_UNDEFINED;

    stack_buf = var_buf + b->var_count;
    sf->var_refs = (JSVarRef **)(stack_buf + b->stack_size);
    for(i = 0; i < b->var_ref_count; i++)
        sf->var_refs[i] = NULL;
    sp = stack_buf;
    pc = b->byte_code_buf;`,
  `    b = p->u.func.function_bytecode;
    /* compiled code bound to this bytecode (design-doc/01 §7.2) */
    if (!img && b->ctk_code && !(flags & JS_CALL_FLAG_GENERATOR))
        return b->ctk_code(caller_ctx, func_obj, this_obj, new_target, argc, argv, flags);

    if (img) {
        ctk_assume_constant(img, sizeof(*img));
        ctk_assume_constant(img->code, img->byte_code_len);
        b_arg_count = img->arg_count;
        b_var_count = img->var_count;
        b_stack_size = img->stack_size;
        b_var_ref_count = img->var_ref_count;
        arg_allocated_size = b_arg_count;
    } else {
        b_arg_count = b->arg_count;
        b_var_count = b->var_count;
        b_stack_size = b->stack_size;
        b_var_ref_count = b->var_ref_count;
        if (unlikely(argc < b_arg_count || (flags & JS_CALL_FLAG_COPY_ARGV))) {
            arg_allocated_size = b_arg_count;
        } else {
            arg_allocated_size = 0;
        }
    }

    alloca_size = sizeof(JSValue) * (arg_allocated_size + b_var_count +
                                     b_stack_size) +
        sizeof(JSVarRef *) * b_var_ref_count;
    if (js_check_stack_overflow(rt, alloca_size))
        return JS_ThrowStackOverflow(caller_ctx);

    sf->js_mode = img ? img->js_mode : b->js_mode;
    arg_buf = argv;
    sf->arg_count = argc;
    sf->cur_func = (JSValue)func_obj;
    var_refs = p->u.func.var_refs;

    local_buf = alloca(alloca_size);
    if (img)
        ctk_assume_private(local_buf, alloca_size);
    if (unlikely(arg_allocated_size)) {
        arg_buf = local_buf;
        if (img) {
            /* a constant trip count: the specializer unrolls it */
            for(i = 0; i < b_arg_count; i++)
                arg_buf[i] = i < argc ? JS_DupValue(caller_ctx, argv[i]) : JS_UNDEFINED;
        } else {
            int n = min_int(argc, b_arg_count);
            for(i = 0; i < n; i++)
                arg_buf[i] = JS_DupValue(caller_ctx, argv[i]);
            for(; i < b_arg_count; i++)
                arg_buf[i] = JS_UNDEFINED;
        }
        sf->arg_count = b_arg_count;
    }
    var_buf = local_buf + arg_allocated_size;
    /* on the image path the frame record gets no pointer into the private block: nothing a stubbed function does reads
       them (no closure captures its locals, no arguments object, no direct eval: images.ts's subset) */
    sf->var_buf = img ? NULL : var_buf;
    sf->arg_buf = img ? NULL : arg_buf;

    for(i = 0; i < b_var_count; i++)
        var_buf[i] = JS_UNDEFINED;

    stack_buf = var_buf + b_var_count;
    sf->var_refs = img ? NULL : (JSVarRef **)(stack_buf + b_stack_size);
    for(i = 0; i < b_var_ref_count; i++)
        sf->var_refs[i] = NULL;
    sp = stack_buf;
    pc = img ? img->code : b->byte_code_buf;`,
);

// 4b. a generator resumes at a saved pc (dynamic): never on the image path, where pc must be a constant at the marker
edit(
  'generator resume',
  `    if (unlikely(JS_VALUE_GET_TAG(func_obj) != JS_TAG_OBJECT)) {
        if (flags & JS_CALL_FLAG_GENERATOR) {`,
  `    if (unlikely(JS_VALUE_GET_TAG(func_obj) != JS_TAG_OBJECT)) {
        if (!img && (flags & JS_CALL_FLAG_GENERATOR)) {`,
);

// 5. the specialization key: the program counter, at every turn of the dispatch loop
edit(
  'marker',
  `    for(;;) {
        int call_argc;
        JSValue *call_argv;

        SWITCH(pc) {`,
  `    for(;;) {
        int call_argc;
        JSValue *call_argv;

        if (img)
            ctk_specialize_on(pc);
        SWITCH(pc) {`,
);

// 6. exceptions on the image path: a stubbed function has no catch marker (images.ts's subset; the catch table of
//    design-doc/01 §6.5 is phase D's), so the stack is freed and the exception returned
edit(
  'exception',
  `    if (!rt->current_exception_is_uncatchable) {
        while (sp > stack_buf) {`,
  `    if (img) {
        while (sp > stack_buf) {
            sp--;
            JS_FreeValue(ctx, *sp);
        }
    } else if (!rt->current_exception_is_uncatchable) {
        while (sp > stack_buf) {`,
);
edit('exit: kind', '    if (b->func_kind != JS_FUNC_NORMAL) {\n    done_generator:', '    if (!img && b->func_kind != JS_FUNC_NORMAL) {\n    done_generator:');
edit('exit: var refs', '        if (unlikely(b->var_ref_count != 0)) {\n            /* variable references reference the stack: must close them */', '        if (unlikely(b_var_ref_count != 0)) {\n            /* variable references reference the stack: must close them */');

// 7. the binding hook, where a JSFunctionBytecode is made: read from bytecode, and compiled from source
edit(
  'bind on read',
  `        if (JS_ReadFunctionBytecode(s, b, byte_code_offset, b->byte_code_len))
            goto fail;
        bc_read_trace(s, "}\\n");
    }`,
  `        if (JS_ReadFunctionBytecode(s, b, byte_code_offset, b->byte_code_len))
            goto fail;
        bc_read_trace(s, "}\\n");
    }
    ctk_bind(b);`,
);
edit(
  'bind on compile',
  '    b->stack_size = stack_size;\n',
  '    b->stack_size = stack_size;\n    ctk_bind(b);\n',
);
// ctk_bind is defined in c/ctk-qjs-bind.c, in quickjs.c's unit after it: declared before its first use
edit('bind declaration', 'static JSValue js_create_function(JSContext *ctx, JSFunctionDef *fd)\n{', 'static void ctk_bind(JSFunctionBytecode *b);\n\nstatic JSValue js_create_function(JSContext *ctx, JSFunctionDef *fd)\n{');

const dir = mkdtempSync(join(tmpdir(), 'ctk-qjs-patch-'));
mkdirSync(join(dir, 'a'));
mkdirSync(join(dir, 'b'));
writeFileSync(join(dir, 'a', 'quickjs.c'), pristine);
writeFileSync(join(dir, 'b', 'quickjs.c'), s);
let diff = '';
try {
  execFileSync('diff', ['-u', 'a/quickjs.c', 'b/quickjs.c'], { cwd: dir, encoding: 'utf8' });
} catch (e) {
  diff = (e as { stdout: string }).stdout;
}
diff = diff.replace(/^--- a\/quickjs\.c.*$/m, '--- a/quickjs.c').replace(/^\+\+\+ b\/quickjs\.c.*$/m, '+++ b/quickjs.c');
writeFileSync(join(root, 'apps', 'qjs', 'quickjs', 'ctk-qjs.patch'), diff);
console.log(`apps/qjs/quickjs/ctk-qjs.patch: ${diff.split('\n').length} lines`);

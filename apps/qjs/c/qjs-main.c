/* qjs-main.c — the main of apps/qjs's program: QuickJS (quickjs/quickjs-qjs.c) with its std and os modules, compiled by
   ctk-c and run natively by apps/wasm's WASI host. One runtime per process, initialized the same way in every mode, so
   that a program's bytecode reads back with the same atoms in the dump and in the run (CTK-JS-020 design-doc/01 §2.8):

     qjs FILE.js | -                 run a script (a module when FILE ends in .mjs; stdin, -, is a script)
     qjs --compile IN.js|- OUT.bin   QuickJS's own compiler: the script's bytecode (JS_WriteObject), not run;
                                     OUT may be - (nothing written: only whether it compiles)
     qjs --run-bytecode IN.bin       read the bytecode (JS_ReadObject) and run it
     qjs --dump IN.bin               read the bytecode and print its functions, one JSON object per line
                                     (c/ctk-qjs-dump.c)
     qjs [ARG …]                     a built program (qjs_program not empty): run its embedded bytecode, the
                                     arguments its scriptArgs

   An uncaught exception ends the process with status 1 and the line `uncaught <constructor name>: <String(e)>` on
   stderr, then the exception's stack when it has one; the runners (tools/corpus.ts, tools/test262.ts) read that line. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "quickjs.h"
#include "quickjs-libc.h"

/* c/ctk-qjs-dump.c, in quickjs.c's translation unit */
int ctk_qjs_dump(JSContext *ctx, JSValueConst obj, FILE *out);
/* a built program's bytecode (src/images.ts's program.c; empty in the interpreter-only build, c/ctk-qjs-noimages.c) */
extern const uint8_t qjs_program[];
extern const uint32_t qjs_program_size;
/* c/ctk-qjs-bind.c: functions bound to compiled code, and looked up */
extern uint32_t ctk_bound, ctk_looked_up;

static uint8_t *read_input(const char *path, size_t *len)
{
    FILE *f = strcmp(path, "-") == 0 ? stdin : fopen(path, "rb");
    size_t cap = 1 << 16, n = 0, got;
    uint8_t *buf;
    if (!f) {
        perror(path);
        exit(2);
    }
    buf = malloc(cap + 1);
    while (buf && (got = fread(buf + n, 1, cap - n, f)) > 0) {
        n += got;
        if (n == cap) {
            cap *= 2;
            buf = realloc(buf, cap + 1);
        }
    }
    if (!buf) {
        fprintf(stderr, "qjs: out of memory reading %s\n", path);
        exit(2);
    }
    if (f != stdin)
        fclose(f);
    buf[n] = 0;
    *len = n;
    return buf;
}

/* the pending exception as one line on stderr (its constructor's name and its string), then its stack */
static void report_exception(JSContext *ctx)
{
    JSValue ex = JS_GetException(ctx);
    const char *name = NULL, *str = NULL, *stack = NULL;
    JSValue ctor = JS_UNDEFINED, n = JS_UNDEFINED, st = JS_UNDEFINED;
    if (JS_IsObject(ex)) {
        ctor = JS_GetPropertyStr(ctx, ex, "constructor");
        if (JS_IsObject(ctor))
            n = JS_GetPropertyStr(ctx, ctor, "name");
        st = JS_GetPropertyStr(ctx, ex, "stack");
    }
    if (JS_IsString(n))
        name = JS_ToCString(ctx, n);
    str = JS_ToCString(ctx, ex);
    if (JS_IsString(st))
        stack = JS_ToCString(ctx, st);
    fprintf(stderr, "uncaught %s: %s\n", name ? name : (JS_IsObject(ex) ? "Object" : "value"), str ? str : "?");
    if (stack)
        fputs(stack, stderr);
    JS_FreeCString(ctx, name);
    JS_FreeCString(ctx, str);
    JS_FreeCString(ctx, stack);
    JS_FreeValue(ctx, st);
    JS_FreeValue(ctx, n);
    JS_FreeValue(ctx, ctor);
    JS_FreeValue(ctx, ex);
}

static int has_suffix(const char *s, const char *suffix)
{
    size_t a = strlen(s), b = strlen(suffix);
    return a >= b && strcmp(s + a - b, suffix) == 0;
}

/* a module when the file is .mjs, else a script: never guessed from the text (a test262 script may well start with
   `import(`, and stdin, `-`, is a script) */
static int eval_flags_for(const char *path)
{
    return has_suffix(path, ".mjs") ? JS_EVAL_TYPE_MODULE : JS_EVAL_TYPE_GLOBAL;
}

/* run a compiled script or module (`fn` is consumed), then the pending jobs; 0, or 1 after an uncaught exception */
static int run_function(JSContext *ctx, JSValue fn)
{
    JSValue v;
    int module = JS_VALUE_GET_TAG(fn) == JS_TAG_MODULE;
    if (module)
        js_module_set_import_meta(ctx, fn, 1, 1);
    v = JS_EvalFunction(ctx, fn);
    if (module && !JS_IsException(v))
        v = js_std_await(ctx, v);   /* a module's evaluation is a promise */
    if (JS_IsException(v)) {
        report_exception(ctx);
        return 1;
    }
    JS_FreeValue(ctx, v);
    js_std_loop(ctx);
    return 0;
}

int main(int argc, char **argv)
{
    JSRuntime *rt = JS_NewRuntime();
    JSContext *ctx;
    const char *mode = argc > 1 && strncmp(argv[1], "--", 2) == 0 ? argv[1] : "";
    int argi = *mode ? 2 : 1, status = 0;
    size_t len;
    uint8_t *buf;

    if (rt && qjs_program_size) {           /* a built program: its own bytecode, read and run */
        JSValue fn;
        js_std_init_handlers(rt);
        ctx = JS_NewContext(rt);
        js_init_module_std(ctx, "std");
        js_init_module_os(ctx, "os");
        JS_SetModuleLoaderFunc2(rt, NULL, js_module_loader, js_module_check_attributes, NULL);
        js_std_add_helpers(ctx, argc - 1, argv + 1);
        fn = JS_ReadObject(ctx, qjs_program, qjs_program_size, JS_READ_OBJ_BYTECODE);
        if (JS_IsException(fn)) {
            report_exception(ctx);
            return 1;
        }
        status = run_function(ctx, fn);
        fflush(stdout);
        if (getenv("CTK_QJS_STATS"))
            fprintf(stderr, "ctk-qjs: %u of %u functions bound to compiled code\n", ctk_bound, ctk_looked_up);
        return status;
    }
    if (!rt || argi >= argc) {
        fprintf(stderr, "usage: qjs FILE.js | --compile IN.js OUT.bin | --run-bytecode IN.bin | --dump IN.bin\n");
        return 2;
    }
    js_std_init_handlers(rt);
    ctx = JS_NewContext(rt);
    js_init_module_std(ctx, "std");
    js_init_module_os(ctx, "os");
    JS_SetModuleLoaderFunc2(rt, NULL, js_module_loader, js_module_check_attributes, NULL);
    js_std_add_helpers(ctx, argc - argi, argv + argi);
    buf = read_input(argv[argi], &len);

    if (!strcmp(mode, "--compile")) {
        JSValue fn = JS_Eval(ctx, (const char *)buf, len, argv[argi], eval_flags_for(argv[argi]) | JS_EVAL_FLAG_COMPILE_ONLY);
        if (JS_IsException(fn)) {
            report_exception(ctx);
            status = 1;
        } else if (argi + 1 < argc && strcmp(argv[argi + 1], "-") != 0) {
            size_t n;
            uint8_t *bin = JS_WriteObject(ctx, &n, fn, JS_WRITE_OBJ_BYTECODE);
            FILE *f = fopen(argv[argi + 1], "wb");
            if (!bin || !f || fwrite(bin, 1, n, f) != n) {
                fprintf(stderr, "qjs: cannot write %s\n", argv[argi + 1]);
                status = 2;
            }
            if (f)
                fclose(f);
            js_free(ctx, bin);
            JS_FreeValue(ctx, fn);
        } else
            JS_FreeValue(ctx, fn);
    } else if (!strcmp(mode, "--run-bytecode") || !strcmp(mode, "--dump")) {
        JSValue fn = JS_ReadObject(ctx, buf, len, JS_READ_OBJ_BYTECODE);
        if (JS_IsException(fn)) {
            report_exception(ctx);
            status = 1;
        } else if (!strcmp(mode, "--dump")) {
            status = ctk_qjs_dump(ctx, fn, stdout) ? 2 : 0;
            JS_FreeValue(ctx, fn);
        } else {
            if (JS_VALUE_GET_TAG(fn) == JS_TAG_MODULE && JS_ResolveModule(ctx, fn) < 0) {
                JS_FreeValue(ctx, fn);
                report_exception(ctx);
                status = 1;
            } else
                status = run_function(ctx, fn);
        }
    } else if (!*mode) {
        JSValue fn = JS_Eval(ctx, (const char *)buf, len, argv[argi], eval_flags_for(argv[argi]) | JS_EVAL_FLAG_COMPILE_ONLY);
        if (JS_IsException(fn)) {
            report_exception(ctx);
            status = 1;
        } else
            status = run_function(ctx, fn);
    } else {
        fprintf(stderr, "qjs: unknown mode %s\n", mode);
        status = 2;
    }
    free(buf);
    fflush(stdout);
    /* the runtime is not freed: the process ends here, and a leak check would only cost time */
    return status;
}

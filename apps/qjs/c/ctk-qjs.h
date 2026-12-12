/* ctk-qjs.h — what apps/qjs adds to QuickJS's quickjs.c (included by its patch, quickjs/ctk-qjs.patch, after
   quickjs.h): the specialization annotations of CTK-045, and the image of a function (CTK-JS-020 design-doc/01 §6.1).

   The annotations (ctk_specialize_on, ctk_assume_constant, ctk_assume_private, design-doc/01 §5.2) are CTK-045's
   <ctk/specialize.h> when the build defines CTK_QJS_SPECIALIZE under ctk-c, and empty otherwise, so the annotated
   interpreter is QuickJS as it was for every other build: the interpreted engine (`interp`), gcc, clang.

   An image is the part of one JavaScript function that is fixed at build time: its bytecode as the program's runtime
   holds it (atoms relocated) and the header fields the interpreter reads. The build writes one per function as static
   constant data (src/images.ts), with a stub per function it compiles: a function that calls the interpreter,
   js_call_bytecode, with the image; the specializer replaces that call by the interpreter's work for that bytecode.
   At run time a JSFunctionBytecode whose bytes and header equal an image's is bound to its stub (ctk_bind,
   c/ctk-qjs-bind.c, design-doc/01 §7.1). */
#ifndef CTK_QJS_H
#define CTK_QJS_H

#if defined(CTK_QJS_SPECIALIZE) && defined(__ctk_c__)
#include <ctk/specialize.h>
#else
#define ctk_specialize_on(x) ((void)0)
#define ctk_assume_constant(p, n) ((void)0)
#define ctk_assume_private(p, n) ((void)0)
#endif

#include <stdint.h>

/* JS_CallInternal's shape: a function's compiled code */
typedef JSValue (*CtkCallFn)(JSContext *ctx, JSValueConst func_obj, JSValueConst this_obj, JSValueConst new_target,
                             int argc, JSValue *argv, int flags);

typedef struct CtkImage {
    const uint8_t *code;           /* the relocated bytecode: equal to b->byte_code_buf's bytes when bound */
    uint32_t byte_code_len;
    uint32_t hash;                 /* ctk_hash of the bytes (the table is sorted by it) */
    uint16_t arg_count, var_count, stack_size, var_ref_count;
    uint8_t func_kind, js_mode;
    CtkCallFn stub;                /* this function's compiled code */
} CtkImage;

/* the program's images, sorted by hash (src/images.ts writes them; c/ctk-qjs-noimages.c is the empty table of the
   interpreter-only build) */
extern const CtkImage *const ctk_images[];
extern const uint32_t ctk_image_count;

#endif /* CTK_QJS_H */

/* ctk-qjs.h — what apps/qjs adds to QuickJS's quickjs.c (included by its patch, quickjs/ctk-qjs.patch): the
   specialization annotations of CTK-045 (the intrinsics ctk_specialize_on, ctk_assume_constant, ctk_assume_private,
   design-doc/01 §5.2 of CTK-JS-020). They are empty unless the build defines CTK_QJS_SPECIALIZE under ctk-c, so the
   annotated interpreter is QuickJS as it was for every other build: the interpreted engine (`interp`), gcc, clang. */
#ifndef CTK_QJS_H
#define CTK_QJS_H

#if defined(CTK_QJS_SPECIALIZE) && defined(__ctk_c__)
#include <ctk/specialize.h>
#else
#define ctk_specialize_on(x) ((void)0)
#define ctk_assume_constant(p, n) ((void)0)
#define ctk_assume_private(p, n) ((void)0)
#endif

#endif /* CTK_QJS_H */

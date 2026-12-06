/* stdarg.h — ctk-c's freestanding header. A va_list is a pointer into the caller's buffer of variadic arguments. */
#ifndef __CTK_STDARG_H
#define __CTK_STDARG_H
typedef __builtin_va_list va_list;
typedef __builtin_va_list __gnuc_va_list;
#ifdef __ctk_c__
/* (C23 allows va_start(ap); the second argument, when given, is not evaluated) */
#define va_start(ap, ...) __builtin_va_start(ap)
#else
#define va_start(ap, last) __builtin_va_start(ap, last)
#endif
#define va_arg(ap, type) __builtin_va_arg(ap, type)
#define va_end(ap) __builtin_va_end(ap)
#define va_copy(dst, src) __builtin_va_copy(dst, src)
#define __va_copy(dst, src) __builtin_va_copy(dst, src)
#endif

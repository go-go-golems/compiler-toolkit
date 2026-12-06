/* stddef.h — ctk-c's freestanding header (wasm32, ILP32) */
#ifndef __CTK_STDDEF_H
#define __CTK_STDDEF_H
typedef __SIZE_TYPE__ size_t;
typedef __PTRDIFF_TYPE__ ptrdiff_t;
#ifndef __cplusplus
typedef __WCHAR_TYPE__ wchar_t;
#endif
typedef struct { long long __ll __attribute__((aligned(8))); double __ld __attribute__((aligned(8))); } max_align_t;
#define NULL ((void *)0)
#define offsetof(type, member) __builtin_offsetof(type, member)
#endif

/* stddef.h — ctk-c's freestanding header (wasm32, ILP32). As clang's: with none of the __need_* macros defined it
   defines all of C11's stddef.h; with some, only those (musl's bits/alltypes.h asks for wchar_t, wint_t and
   max_align_t this way), and the __need_* macros are undefined again. */
#if !defined(__need_ptrdiff_t) && !defined(__need_size_t) && !defined(__need_wchar_t) && !defined(__need_NULL) && \
    !defined(__need_max_align_t) && !defined(__need_offsetof) && !defined(__need_wint_t)
#define __need_ptrdiff_t
#define __need_size_t
#define __need_wchar_t
#define __need_NULL
#define __need_max_align_t
#define __need_offsetof
#endif

#if defined(__need_ptrdiff_t)
#ifndef __CTK_ptrdiff_t
#define __CTK_ptrdiff_t
typedef __PTRDIFF_TYPE__ ptrdiff_t;
#endif
#undef __need_ptrdiff_t
#endif

#if defined(__need_size_t)
#ifndef __CTK_size_t
#define __CTK_size_t
typedef __SIZE_TYPE__ size_t;
#endif
#undef __need_size_t
#endif

#if defined(__need_wchar_t)
#if !defined(__CTK_wchar_t) && !defined(__cplusplus)
#define __CTK_wchar_t
typedef __WCHAR_TYPE__ wchar_t;
#endif
#undef __need_wchar_t
#endif

#if defined(__need_wint_t)
#ifndef __CTK_wint_t
#define __CTK_wint_t
typedef __WINT_TYPE__ wint_t;
#endif
#undef __need_wint_t
#endif

#if defined(__need_max_align_t)
#ifndef __CTK_max_align_t
#define __CTK_max_align_t
typedef struct { long long __ll __attribute__((aligned(8))); double __ld __attribute__((aligned(8))); } max_align_t;
#endif
#undef __need_max_align_t
#endif

#if defined(__need_NULL)
#undef NULL
#define NULL ((void *)0)
#undef __need_NULL
#endif

#if defined(__need_offsetof)
#undef offsetof
#define offsetof(type, member) __builtin_offsetof(type, member)
#undef __need_offsetof
#endif

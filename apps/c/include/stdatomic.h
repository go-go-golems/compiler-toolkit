/* stdatomic.h — C11's atomics (7.17) for ctk-c's wasm32 modules, which have one thread and no shared memory: every
   operation is the plain one, which is atomic when nothing runs concurrently, and every fence is nothing. ctk-c reads
   `_Atomic T` and `_Atomic(T)` as T. The read-modify-write operations are GNU statement expressions (ctk-c and clang
   have them) that evaluate the pointer once and give the old value. */
#ifndef __CTK_STDATOMIC_H
#define __CTK_STDATOMIC_H
#include <stddef.h>
#include <stdint.h>

typedef enum {
  memory_order_relaxed,
  memory_order_consume,
  memory_order_acquire,
  memory_order_release,
  memory_order_acq_rel,
  memory_order_seq_cst
} memory_order;

#define ATOMIC_BOOL_LOCK_FREE 2
#define ATOMIC_CHAR_LOCK_FREE 2
#define ATOMIC_CHAR16_T_LOCK_FREE 2
#define ATOMIC_CHAR32_T_LOCK_FREE 2
#define ATOMIC_WCHAR_T_LOCK_FREE 2
#define ATOMIC_SHORT_LOCK_FREE 2
#define ATOMIC_INT_LOCK_FREE 2
#define ATOMIC_LONG_LOCK_FREE 2
#define ATOMIC_LLONG_LOCK_FREE 2
#define ATOMIC_POINTER_LOCK_FREE 2

typedef _Atomic _Bool atomic_bool;
typedef _Atomic char atomic_char;
typedef _Atomic signed char atomic_schar;
typedef _Atomic unsigned char atomic_uchar;
typedef _Atomic short atomic_short;
typedef _Atomic unsigned short atomic_ushort;
typedef _Atomic int atomic_int;
typedef _Atomic unsigned atomic_uint;
typedef _Atomic long atomic_long;
typedef _Atomic unsigned long atomic_ulong;
typedef _Atomic long long atomic_llong;
typedef _Atomic unsigned long long atomic_ullong;
typedef _Atomic uint_least16_t atomic_char16_t;
typedef _Atomic uint_least32_t atomic_char32_t;
typedef _Atomic int atomic_wchar_t;
typedef _Atomic int_least8_t atomic_int_least8_t;
typedef _Atomic uint_least8_t atomic_uint_least8_t;
typedef _Atomic int_least16_t atomic_int_least16_t;
typedef _Atomic uint_least16_t atomic_uint_least16_t;
typedef _Atomic int_least32_t atomic_int_least32_t;
typedef _Atomic uint_least32_t atomic_uint_least32_t;
typedef _Atomic int_least64_t atomic_int_least64_t;
typedef _Atomic uint_least64_t atomic_uint_least64_t;
typedef _Atomic intptr_t atomic_intptr_t;
typedef _Atomic uintptr_t atomic_uintptr_t;
typedef _Atomic size_t atomic_size_t;
typedef _Atomic ptrdiff_t atomic_ptrdiff_t;
typedef _Atomic intmax_t atomic_intmax_t;
typedef _Atomic uintmax_t atomic_uintmax_t;

#ifdef __clang__
/* clang (the reference build compiles this header too): its own builtins, as its stdatomic.h; on wasm32 without
   threads it lowers them to plain accesses */
#define ATOMIC_VAR_INIT(value) (value)
#define kill_dependency(y) (y)
#define atomic_init __c11_atomic_init
#define atomic_thread_fence(order) __c11_atomic_thread_fence(order)
#define atomic_signal_fence(order) __c11_atomic_signal_fence(order)
#define atomic_is_lock_free(obj) __c11_atomic_is_lock_free(sizeof(*(obj)))
#define atomic_store(obj, desired) __c11_atomic_store(obj, desired, __ATOMIC_SEQ_CST)
#define atomic_store_explicit __c11_atomic_store
#define atomic_load(obj) __c11_atomic_load(obj, __ATOMIC_SEQ_CST)
#define atomic_load_explicit __c11_atomic_load
#define atomic_exchange(obj, desired) __c11_atomic_exchange(obj, desired, __ATOMIC_SEQ_CST)
#define atomic_exchange_explicit __c11_atomic_exchange
#define atomic_compare_exchange_strong(obj, expected, desired)                                                         \
  __c11_atomic_compare_exchange_strong(obj, expected, desired, __ATOMIC_SEQ_CST, __ATOMIC_SEQ_CST)
#define atomic_compare_exchange_strong_explicit __c11_atomic_compare_exchange_strong
#define atomic_compare_exchange_weak(obj, expected, desired)                                                           \
  __c11_atomic_compare_exchange_weak(obj, expected, desired, __ATOMIC_SEQ_CST, __ATOMIC_SEQ_CST)
#define atomic_compare_exchange_weak_explicit __c11_atomic_compare_exchange_weak
#define atomic_fetch_add(obj, arg) __c11_atomic_fetch_add(obj, arg, __ATOMIC_SEQ_CST)
#define atomic_fetch_add_explicit __c11_atomic_fetch_add
#define atomic_fetch_sub(obj, arg) __c11_atomic_fetch_sub(obj, arg, __ATOMIC_SEQ_CST)
#define atomic_fetch_sub_explicit __c11_atomic_fetch_sub
#define atomic_fetch_or(obj, arg) __c11_atomic_fetch_or(obj, arg, __ATOMIC_SEQ_CST)
#define atomic_fetch_or_explicit __c11_atomic_fetch_or
#define atomic_fetch_xor(obj, arg) __c11_atomic_fetch_xor(obj, arg, __ATOMIC_SEQ_CST)
#define atomic_fetch_xor_explicit __c11_atomic_fetch_xor
#define atomic_fetch_and(obj, arg) __c11_atomic_fetch_and(obj, arg, __ATOMIC_SEQ_CST)
#define atomic_fetch_and_explicit __c11_atomic_fetch_and
typedef struct {
  _Atomic(_Bool) __v;
} atomic_flag;
#define ATOMIC_FLAG_INIT {0}
#define atomic_flag_test_and_set(obj) __c11_atomic_exchange(&(obj)->__v, 1, __ATOMIC_SEQ_CST)
#define atomic_flag_test_and_set_explicit(obj, order) __c11_atomic_exchange(&(obj)->__v, 1, order)
#define atomic_flag_clear(obj) __c11_atomic_store(&(obj)->__v, 0, __ATOMIC_SEQ_CST)
#define atomic_flag_clear_explicit(obj, order) __c11_atomic_store(&(obj)->__v, 0, order)
#else
#define ATOMIC_VAR_INIT(value) (value)
#define kill_dependency(y) (y)
#define atomic_init(obj, value) ((void)(*(obj) = (value)))
#define atomic_thread_fence(order) ((void)(order))
#define atomic_signal_fence(order) ((void)(order))
#define atomic_is_lock_free(obj) ((void)(obj), 1)

#define atomic_store(obj, desired) ((void)(*(obj) = (desired)))
#define atomic_store_explicit(obj, desired, order) ((void)(order), atomic_store(obj, desired))
#define atomic_load(obj) (*(obj))
#define atomic_load_explicit(obj, order) ((void)(order), atomic_load(obj))
#define atomic_exchange(obj, desired)                                                                                  \
  ({                                                                                                                   \
    __typeof__(obj) __ctk_p = (obj);                                                                                   \
    __typeof__(*__ctk_p) __ctk_old = *__ctk_p;                                                                         \
    *__ctk_p = (desired);                                                                                              \
    __ctk_old;                                                                                                         \
  })
#define atomic_exchange_explicit(obj, desired, order) ((void)(order), atomic_exchange(obj, desired))
/* *obj == *expected: *obj = desired, true; otherwise *expected = *obj, false */
#define atomic_compare_exchange_strong(obj, expected, desired)                                                         \
  ({                                                                                                                   \
    __typeof__(obj) __ctk_p = (obj);                                                                                   \
    __typeof__(expected) __ctk_e = (expected);                                                                         \
    __typeof__(*__ctk_p) __ctk_d = (desired); /* evaluated either way, as a function's argument is */                \
    _Bool __ctk_ok = *__ctk_p == *__ctk_e;                                                                             \
    if (__ctk_ok) *__ctk_p = __ctk_d;                                                                                  \
    else *__ctk_e = *__ctk_p;                                                                                          \
    __ctk_ok;                                                                                                          \
  })
#define atomic_compare_exchange_weak(obj, expected, desired) atomic_compare_exchange_strong(obj, expected, desired)
#define atomic_compare_exchange_strong_explicit(obj, expected, desired, s, f)                                          \
  ((void)(s), (void)(f), atomic_compare_exchange_strong(obj, expected, desired))
#define atomic_compare_exchange_weak_explicit(obj, expected, desired, s, f)                                            \
  ((void)(s), (void)(f), atomic_compare_exchange_strong(obj, expected, desired))

#define __CTK_ATOMIC_RMW(obj, op, arg)                                                                                 \
  ({                                                                                                                   \
    __typeof__(obj) __ctk_p = (obj);                                                                                   \
    __typeof__(*__ctk_p) __ctk_old = *__ctk_p;                                                                         \
    *__ctk_p = __ctk_old op (arg);                                                                                     \
    __ctk_old;                                                                                                         \
  })
#define atomic_fetch_add(obj, arg) __CTK_ATOMIC_RMW(obj, +, arg)
#define atomic_fetch_sub(obj, arg) __CTK_ATOMIC_RMW(obj, -, arg)
#define atomic_fetch_or(obj, arg) __CTK_ATOMIC_RMW(obj, |, arg)
#define atomic_fetch_xor(obj, arg) __CTK_ATOMIC_RMW(obj, ^, arg)
#define atomic_fetch_and(obj, arg) __CTK_ATOMIC_RMW(obj, &, arg)
#define atomic_fetch_add_explicit(obj, arg, order) ((void)(order), atomic_fetch_add(obj, arg))
#define atomic_fetch_sub_explicit(obj, arg, order) ((void)(order), atomic_fetch_sub(obj, arg))
#define atomic_fetch_or_explicit(obj, arg, order) ((void)(order), atomic_fetch_or(obj, arg))
#define atomic_fetch_xor_explicit(obj, arg, order) ((void)(order), atomic_fetch_xor(obj, arg))
#define atomic_fetch_and_explicit(obj, arg, order) ((void)(order), atomic_fetch_and(obj, arg))

typedef struct {
  _Bool __v;
} atomic_flag;
#define ATOMIC_FLAG_INIT {0}
#define atomic_flag_test_and_set(obj)                                                                                  \
  ({                                                                                                                   \
    atomic_flag *__ctk_f = (obj);                                                                                      \
    _Bool __ctk_old = __ctk_f->__v;                                                                                    \
    __ctk_f->__v = 1;                                                                                                  \
    __ctk_old;                                                                                                         \
  })
#define atomic_flag_test_and_set_explicit(obj, order) ((void)(order), atomic_flag_test_and_set(obj))
#define atomic_flag_clear(obj) ((void)((obj)->__v = 0))
#define atomic_flag_clear_explicit(obj, order) ((void)(order), atomic_flag_clear(obj))
#endif
#endif

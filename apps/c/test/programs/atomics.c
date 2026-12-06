/* atomics.c — C11's _Atomic(T) type specifier (ctk-c reads it as T, like the _Atomic qualifier: a wasm32 module has
 * one thread), <stdatomic.h>'s operations, and __builtin_frame_address(0), which QuickJS compares with a limit to stop
 * deep recursion (CTK-011 rung 8: quickjs-libc.c's `atomic_fetch_add((_Atomic(uint32_t) *)ptr, v)` was refused). */
#include "io.h"
#include <stdatomic.h>
#include <stdint.h>

static _Atomic(uint32_t) counter = 5;
static _Atomic int qualified = 7;
struct node { _Atomic(struct node *) next; _Atomic(long long) big; int plain; };
typedef _Atomic(unsigned char) abyte;

/* quickjs-libc.c's shape */
static int add_int(int *ptr, int v) { return atomic_fetch_add((_Atomic(uint32_t) *)ptr, v) + v; }

static uintptr_t depth_addr[4];
static void descend(int n) {
  volatile char pad[64];
  pad[0] = (char)n;
  depth_addr[n] = (uintptr_t)__builtin_frame_address(0);
  if (n < 3) descend(n + 1);
  (void)pad[0];
}

int main(void) {
  struct node a = { 0, 1LL << 40, 3 }, b = { &a, 2, 4 };
  abyte byte = 250;
  atomic_int ai = ATOMIC_VAR_INIT(10);
  atomic_flag f = ATOMIC_FLAG_INIT;
  _Atomic int r = 41;
  int expected = 41;

  print_int(sizeof(_Atomic(uint32_t))); NL();
  print_int(sizeof(struct node)); NL();
  print_uint(atomic_fetch_add(&counter, 3)); NL();
  print_uint(atomic_load(&counter)); NL();
  print_int(atomic_exchange(&qualified, 9)); NL();
  print_int(qualified); NL();
  print_int(add_int((int *)&r, 1)); NL();
  print_int(atomic_compare_exchange_strong(&r, &expected, 100)); NL();
  print_int(expected); NL();
  expected = 42;
  print_int(atomic_compare_exchange_strong(&r, &expected, 100)); NL();
  print_int(r); NL();
  /* the desired value is evaluated when the comparison fails too, as a C11 generic function's argument is (PR #11) */
  int d = 5;
  expected = 0;
  print_int(atomic_compare_exchange_strong(&r, &expected, d++)); NL();
  print_int(d); NL();
  print_int(atomic_compare_exchange_weak_explicit(&r, &expected, d++, memory_order_seq_cst, memory_order_relaxed)); NL();
  print_int(d); NL();
  print_int(r); NL();
  print_int(atomic_fetch_sub_explicit(&ai, 4, memory_order_relaxed)); NL();
  print_int(atomic_fetch_or(&ai, 0x30)); NL();
  print_int(atomic_fetch_and(&ai, 0x3c)); NL();
  print_int(atomic_fetch_xor(&ai, 0xff)); NL();
  print_int(atomic_load_explicit(&ai, memory_order_acquire)); NL();
  print_int(atomic_flag_test_and_set(&f)); NL();
  print_int(atomic_flag_test_and_set(&f)); NL();
  atomic_flag_clear(&f);
  print_int(atomic_flag_test_and_set(&f)); NL();
  byte += 10;
  print_int(byte); NL();
  print_i64(b.next->big + b.big); NL();
  atomic_thread_fence(memory_order_seq_cst);
  print_int(atomic_is_lock_free(&ai)); NL();

  descend(0);
  int down = 1;
  for (int i = 1; i < 4; i++) down &= depth_addr[i] < depth_addr[i - 1];
  print_int(down); NL();
  print_int(depth_addr[0] != 0); NL();
  return 0;
}

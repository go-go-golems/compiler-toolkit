/* 24-sjlj-overhead's program: call-heavy work whose error path either longjmps (-DSJLJ: every function on the way may
   unwind, so every call to one tests the flag) or exits (no longjmp anywhere: the module has no tests). The error never
   happens; the two builds do the same work. Three kernels: fib (recursion), a tree walk through a function pointer
   (call_indirect), and a small bytecode VM whose instructions are functions (Lua's shape: every step may raise).
   With -DPCALL the VM's steps also run inside a protected call (setjmp per call), as Lua's lua_pcall does. */
#include <stdio.h>
#include <stdlib.h>
#ifdef SJLJ
#include <setjmp.h>
static jmp_buf on_error;
#endif

static volatile int fail_at = -1;

static void error(int code) {
#ifdef SJLJ
  longjmp(on_error, code);
#else
  exit(code);
#endif
}

static int check(int v) {
  if (v == fail_at) error(3);
  return v;
}

static int fib(int n) {
  if (n < 2) return check(n);
  return fib(n - 1) + fib(n - 2);
}

struct node {
  struct node *l, *r;
  int v;
};
static struct node pool[4096];
static int used;
static struct node *build(int depth, int v) {
  struct node *n = &pool[used++];
  n->v = v;
  n->l = depth ? build(depth - 1, v * 2) : 0;
  n->r = depth ? build(depth - 1, v * 2 + 1) : 0;
  return n;
}
static int visit_sum(struct node *n, int acc) { return acc + check(n->v & 1023); }
static int walk(struct node *n, int (*f)(struct node *, int), int acc) {
  if (!n) return acc;
  acc = walk(n->l, f, acc);
  acc = f(n, acc);
  return walk(n->r, f, acc);
}

/* the VM: each instruction is a function that may raise */
static int stack[64], sp;
static void op_push(int x) { stack[sp++] = check(x); }
static void op_add(int x) {
  (void)x;
  sp--;
  stack[sp - 1] += stack[sp];
}
static void op_mul(int x) { stack[sp - 1] = check(stack[sp - 1] * x) & 0xffff; }
static void op_pop(int x) {
  (void)x;
  sp = check(sp - 1);
}
static void (*const ops[])(int) = { op_push, op_add, op_mul, op_pop };
static const unsigned char code[] = { 0, 3, 0, 4, 1, 2, 5, 0, 7, 1, 3 };
static int run_vm(int rounds) {
  int s = 0;
  for (int r = 0; r < rounds; r++) {
    sp = 0;
    stack[sp++] = r;
    for (unsigned k = 0; k < sizeof code; k += 2 - (code[k] == 1 || code[k] == 3)) ops[code[k]](code[k + 1]);
    s += stack[0];
  }
  return s;
}

#ifdef PCALL
struct ud {
  int rounds, res;
};
static int pcall_vm(struct ud *u) {
#ifdef SJLJ
  jmp_buf saved;
  int status;
  __builtin_memcpy(saved, on_error, sizeof saved);
  if ((status = setjmp(on_error)) == 0) u->res = run_vm(u->rounds);
  __builtin_memcpy(on_error, saved, sizeof saved);
  return status;
#else
  u->res = run_vm(u->rounds);
  return 0;
#endif
}
#endif

int main(void) {
#ifdef SJLJ
  int code = setjmp(on_error);
  if (code) {
    printf("error %d\n", code);
    return code;
  }
#endif
  int f = fib(22);
  struct node *t = build(10, 1);
  int w = 0;
  for (int k = 0; k < 8; k++) w += walk(t, visit_sum, k);
  int v = 0;
#ifdef PCALL
  for (int k = 0; k < 2000; k++) {
    struct ud u = { 5, 0 };
    if (pcall_vm(&u) == 0) v += u.res;
  }
#else
  v = run_vm(10000);
#endif
  printf("fib %d walk %d vm %d\n", f, w, v);
  return 0;
}

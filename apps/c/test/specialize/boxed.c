/* The boxed toy (CTK-JS-020): the toy interpreter (toy.c) built as QuickJS's JS_CallInternal is. A value is 64 bits that
 * box an int or are a double (NaN-boxing: helpers go from one to the other through a union); the operand stack is an
 * alloca whose size the image gives, reached by a pointer; the runtime's postfix increment writes the slot above the
 * stack's top; leaving the function pops what is left with `while (sp > stack)`; helpers with a union in a frame of
 * their own, and branches in them, are called on both sides of a tag test, one with a local whose address escapes. */
#include <ctk/specialize.h>
typedef unsigned char uint8_t;
typedef signed char int8_t;
typedef unsigned long long uint64_t;
enum { CONST, LOADL, STOREL, ADD, LT, JZ, JMP, RET, POSTINC, POPN };
typedef struct { uint8_t op; int8_t arg; } Ins;
typedef uint64_t Val;
#define CODE_MAX 64
#define TAG_INT 0xfffe0000u /* the high word of a boxed int; every other high word is a double's */

int frees;

static Val of_int(int i) { return (uint64_t)TAG_INT << 32 | (unsigned)i; }
static Val of_double(double d) { union { double d; uint64_t u; } x; x.d = d; return x.u; }
static int is_int(Val v) { return (unsigned)(v >> 32) == TAG_INT; }
static double to_double(Val v) {
  union { double d; uint64_t u; } x;
  if (is_int(v)) x.d = (int)v;
  else x.u = v;
  return x.d;
}
__attribute__((noinline)) void free_value(Val v) { frees += is_int(v) ? 1 : 100; }

/* a local whose address goes to memory: a slot that stays memory in the specialized code */
Val *volatile seen;
static int truthy(Val v) {
  Val t = v;
  seen = &t;
  if (is_int(t)) return (int)*seen != 0;
  return to_double(*seen) != 0;
}

/* the runtime's postfix increment: the new value above the old one, in a slot the interpreter never wrote */
__attribute__((noinline)) void post_inc(Val *sp) { sp[0] = of_int((int)sp[-1] + 1); }

static int run(const Ins *code, int n, int stack_size) {
  Val *stack = __builtin_alloca(stack_size * sizeof(Val)), *sp = stack;
  ctk_assume_private(stack, stack_size * sizeof(Val));
  Val locals[3] = { of_int(n), of_int(0), of_int(0) }, r;
  int pc = 0;
  for (;;) {
    ctk_specialize_on(pc);
    ctk_assume_constant(code, CODE_MAX * sizeof(Ins));
    Ins in = code[pc++];
    switch (in.op) {
    case CONST:  *sp++ = of_int(in.arg); break;
    case LOADL:  *sp++ = locals[in.arg]; break;
    case STOREL: locals[in.arg] = *--sp; break;
    case ADD:
      sp--;
      if (is_int(sp[-1]) && is_int(sp[0])) {
        long long s = (long long)(int)sp[-1] + (int)sp[0];
        sp[-1] = (int)s == s ? of_int((int)s) : of_double((double)s);
      } else sp[-1] = of_double(to_double(sp[-1]) + to_double(sp[0]));
      break;
    case POSTINC: post_inc(sp); sp++; break;
    case POPN:   for (int i = -in.arg; i < 0; i++) free_value(sp[i]); sp -= in.arg; break;
    case LT:     sp--; sp[-1] = of_int(to_double(sp[-1]) < to_double(sp[0])); break;
    case JZ:     sp--; if (!truthy(sp[0])) pc = in.arg; break;
    case JMP:    pc = in.arg; break;
    case RET:
      r = sp[-1];
      while (sp > stack) free_value(*--sp);
      return (int)to_double(r);
    }
  }
}

/* int sum(int n) { int s = 0, i = 0; while (i < n) s = s + i++; return s; }, then ten values popped by POPN (as
 * a call frees its arguments: more turns than the copies a block gets per key), eleven left on the stack for RET */
static const Ins SUM[CODE_MAX] = {{CONST,0},{STOREL,1},{CONST,0},{STOREL,2},{LOADL,2},{LOADL,0},{LT,0},{JZ,15},
  {LOADL,1},{LOADL,2},{POSTINC,0},{STOREL,2},{ADD,0},{STOREL,1},{JMP,4},
  {CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{POPN,10},
  {CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{LOADL,1},{RET,0}};

__attribute__((noinline)) int sum(int n) { return run(SUM, n, 12); }

/* The boxed toy (CTK-JS-020): the toy interpreter (toy.c) built as QuickJS's JS_CallInternal is. A value is 64
 * bits that box an int or are a double (NaN-boxing: helpers go from one to the other through a union); the operand stack is an alloca
 * whose size the image gives, reached by a pointer; leaving the function pops what is left with `while (sp > stack)`;
 * helpers with a union in a frame of their own, and branches in them, are called on both sides of a tag test. */
#include <ctk/specialize.h>
typedef unsigned char uint8_t;
typedef signed char int8_t;
typedef unsigned long long uint64_t;
enum { CONST, LOADL, STOREL, ADD, LT, JZ, JMP, RET };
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
    case LT:     sp--; sp[-1] = of_int(to_double(sp[-1]) < to_double(sp[0])); break;
    case JZ:     sp--; if (to_double(sp[0]) == 0) pc = in.arg; break;
    case JMP:    pc = in.arg; break;
    case RET:
      r = sp[-1];
      while (sp > stack) free_value(*--sp);
      return (int)to_double(r);
    }
  }
}

/* int sum(int n) { int s = 0, i = 0; while (i < n) { s = s + i; i = i + 1; } return s; }, eleven values left on the stack (more
 * than the copies a block gets per key: each turn of the pop loop has another address) */
static const Ins SUM[CODE_MAX] = {{CONST,0},{STOREL,1},{CONST,0},{STOREL,2},{LOADL,2},{LOADL,0},{LT,0},{JZ,17},
  {LOADL,1},{LOADL,2},{ADD,0},{STOREL,1},{LOADL,2},{CONST,1},{ADD,0},{STOREL,2},{JMP,4},
  {CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{CONST,9},{LOADL,1},{RET,0}};

__attribute__((noinline)) int sum(int n) { return run(SUM, n, 12); }

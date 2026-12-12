/* The tagged toy of CTK-045 step 2: the toy interpreter (toy.c) with values that carry a tag, as a dynamic language's
 * do. A value is (tag, payload): INT with an int payload, FLT with a float's bits. ADD and LT take the integer path
 * when both tags are INT (ADD in 64 bits, with QuickJS's overflow test `(int)r != r`), and call the runtime otherwise;
 * an overflowing ADD makes a FLT. The runtime returns the payload and leaves the result's tag in a global, so no
 * address of the interpreter's stack reaches a call. */
#include <ctk/specialize.h>
typedef unsigned char uint8_t;
typedef signed char int8_t;
typedef long long int64_t;
enum { CONST, LOADL, STOREL, ADD, LT, JZ, JMP, RET };
enum { INT = 0, FLT = 1 };
typedef struct { uint8_t op; int8_t arg; } Ins;
#define CODE_MAX 64

int ret_tag, slow_tag;

static float as_float(int tag, int v) {
  if (tag == INT) return (float)v;
  union { int i; float f; } u = { .i = v };
  return u.f;
}
static int float_bits(float f) {
  union { int i; float f; } u = { .f = f };
  return u.i;
}
__attribute__((noinline)) int slow_add(int at, int av, int bt, int bv) {
  slow_tag = FLT;
  return float_bits(as_float(at, av) + as_float(bt, bv));
}
__attribute__((noinline)) int slow_lt(int at, int av, int bt, int bv) {
  slow_tag = INT;
  return as_float(at, av) < as_float(bt, bv);
}

static int run(const Ins *code, int n) {
  int stag[16], sval[16], ltag[3] = { INT, INT, INT }, lval[3] = { n, 0, 0 };
  int sp = 0, pc = 0;
  for (;;) {
    ctk_specialize_on(pc);
    ctk_assume_constant(code, CODE_MAX * sizeof(Ins));
    Ins in = code[pc];
    switch (in.op) {
    case CONST:  stag[sp] = INT; sval[sp] = in.arg; sp++; pc++; break;
    case LOADL:  stag[sp] = ltag[in.arg]; sval[sp] = lval[in.arg]; sp++; pc++; break;
    case STOREL: sp--; ltag[in.arg] = stag[sp]; lval[in.arg] = sval[sp]; pc++; break;
    case ADD: {
      sp--;
      int at = stag[sp-1], av = sval[sp-1], bt = stag[sp], bv = sval[sp];
      if (at == INT && bt == INT) {
        int64_t r = (int64_t)av + bv;
        if ((int)r == r) { stag[sp-1] = INT; sval[sp-1] = (int)r; pc++; break; }
      }
      sval[sp-1] = slow_add(at, av, bt, bv);
      stag[sp-1] = slow_tag;
      pc++;
      break;
    }
    case LT: {
      sp--;
      int at = stag[sp-1], av = sval[sp-1], bt = stag[sp], bv = sval[sp];
      if (at == INT && bt == INT) sval[sp-1] = av < bv;
      else sval[sp-1] = slow_lt(at, av, bt, bv);
      stag[sp-1] = INT;
      pc++;
      break;
    }
    case JZ:
      sp--;
      if (stag[sp] == INT ? sval[sp] != 0 : as_float(stag[sp], sval[sp]) != 0) pc++;
      else pc = in.arg;
      break;
    case JMP:    pc = in.arg; break;
    case RET:    ret_tag = stag[sp-1]; return sval[sp-1];
    }
  }
}

/* int sum(int n) { int s = 0, i = 0; while (i < n) { s = s + i; i = i + 1; } return s; } */
static const Ins SUM[CODE_MAX] = {{CONST,0},{STOREL,1},{CONST,0},{STOREL,2},{LOADL,2},{LOADL,0},{LT,0},{JZ,17},
  {LOADL,1},{LOADL,2},{ADD,0},{STOREL,1},{LOADL,2},{CONST,1},{ADD,0},{STOREL,2},{JMP,4},{LOADL,1},{RET,0}};

__attribute__((noinline)) int sum(int n) { return run(SUM, n); }

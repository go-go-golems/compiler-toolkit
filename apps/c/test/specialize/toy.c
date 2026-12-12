/* The toy interpreter of CTK-045 (the explainer's): eight opcodes, an operand stack, three locals; annotated for mid's
 * specializer. sum() calls it with constant bytecode, so ctk-c compiles sum() as the bytecode program. Three details
 * stand for what QuickJS's interpreter does (CTK-JS-020's R0, R5, R11): a small helper reads an instruction's operand
 * through a pointer (inlined before specialization), NEG calls the runtime with the address of the top of the stack (the
 * stack is written to memory around that call), and a prologue loop clears the stack (unrolled: no key bounds it). */
#include <ctk/specialize.h>
typedef unsigned char uint8_t;
typedef signed char int8_t;
enum { CONST, LOADL, STOREL, ADD, LT, JZ, JMP, RET, NEG };
typedef struct { uint8_t op; int8_t arg; } Ins;
#define CODE_MAX 64

static int arg_of(const Ins *in) { return in->arg; }
/* the runtime: negates the value at p */
__attribute__((noinline)) void neg_at(int *p) { *p = -*p; }

static int run(const Ins *code, int n) {
  int stack[16], locals[3] = { n, 0, 0 };
  int sp = 0, pc = 0;
  for (int k = 0; k < 16; k++) stack[k] = 0;
  for (;;) {
    ctk_specialize_on(pc);
    ctk_assume_constant(code, CODE_MAX * sizeof(Ins));
    Ins in = code[pc];
    switch (in.op) {
    case CONST:  stack[sp++] = arg_of(&in);     pc++; break;
    case LOADL:  stack[sp++] = locals[in.arg];  pc++; break;
    case STOREL: locals[in.arg] = stack[--sp];  pc++; break;
    case ADD:    sp--; stack[sp-1] += stack[sp]; pc++; break;
    case LT:     sp--; stack[sp-1] = stack[sp-1] < stack[sp]; pc++; break;
    case JZ:     pc = stack[--sp] ? pc + 1 : in.arg; break;
    case JMP:    pc = in.arg; break;
    case RET:    return stack[sp-1];
    case NEG:    neg_at(&stack[sp-1]);          pc++; break;
    }
  }
}

/* int sum(int n) { int s = 0, i = 0; while (i < n) { s = s + i; i = i + 1; } return s; } */
static const Ins SUM[CODE_MAX] = {{CONST,0},{STOREL,1},{CONST,0},{STOREL,2},{LOADL,2},{LOADL,0},{LT,0},{JZ,17},
  {LOADL,1},{LOADL,2},{ADD,0},{STOREL,1},{LOADL,2},{CONST,1},{ADD,0},{STOREL,2},{JMP,4},{LOADL,1},{RET,0}};

__attribute__((noinline)) int sum(int n) { return run(SUM, n); }

/* -sum(n): the same loop, then NEG */
static const Ins NEGSUM[CODE_MAX] = {{CONST,0},{STOREL,1},{CONST,0},{STOREL,2},{LOADL,2},{LOADL,0},{LT,0},{JZ,17},
  {LOADL,1},{LOADL,2},{ADD,0},{STOREL,1},{LOADL,2},{CONST,1},{ADD,0},{STOREL,2},{JMP,4},{LOADL,1},{NEG,0},{RET,0}};
__attribute__((noinline)) int negsum(int n) { return run(NEGSUM, n); }

/* 26-vm.inc — a small register bytecode interpreter in the shape of Lua's and QuickJS's loops (a dense switch inside
 * for (;;), registers in an array, a jump op), for 26-goto-micro.sh (CTK-014). 26-vm-nogoto.c includes it as is;
 * 26-vm-goto.c defines WITH_GOTO first, which adds one forward goto that is never taken (an error exit, as
 * `goto exception` in QuickJS): the same program, but ctk-c compiles the function in its basic-block scheme. */
#include "../../../../../../apps/wasm/bench/src/bench.h"

enum { OP_LOADK, OP_ADD, OP_SUB, OP_MUL, OP_XOR, OP_SHR, OP_AND, OP_ADDK, OP_JNZ, OP_HALT, OP_MOV, OP_OR };
typedef struct { uint8_t op, a, b, c; } ins;
/* r0 = n; r1 = 0 (sum); r2 = 0 (i)
 * loop: r3 = r2 * r2; r4 = r2 >> 3; r3 = r3 ^ r4; r3 = r3 & 0xffff (r5); r1 = r1 + r3; r2 = r2 + 1; r0 = r0 - 1;
 *       jnz r0 loop; halt (returns r1) */
static const ins prog[] = {
  {OP_LOADK, 1, 0, 0}, {OP_LOADK, 2, 0, 0}, {OP_LOADK, 5, 0xff, 0xff}, {OP_LOADK, 6, 3, 0},
  {OP_MUL, 3, 2, 2}, {OP_SHR, 4, 2, 6}, {OP_XOR, 3, 3, 4}, {OP_AND, 3, 3, 5}, {OP_ADD, 1, 1, 3},
  {OP_ADDK, 2, 1, 0}, {OP_ADDK, 0, 0xff, 0xff}, {OP_JNZ, 0, 4, 0}, {OP_HALT, 1, 0, 0},
};

static __attribute__((noinline)) uint32_t run(const ins *code, uint32_t n) {
  uint32_t r[8] = {0};
  const ins *pc = code;
  r[0] = n;
  for (;;) {
    ins i = *pc++;
    switch (i.op) {
    case OP_LOADK: r[i.a] = (uint32_t)i.b | ((uint32_t)i.c << 8); break;
    case OP_ADD: r[i.a] = r[i.b] + r[i.c]; break;
    case OP_SUB: r[i.a] = r[i.b] - r[i.c]; break;
    case OP_MUL: r[i.a] = r[i.b] * r[i.c]; break;
    case OP_XOR: r[i.a] = r[i.b] ^ r[i.c]; break;
    case OP_SHR: r[i.a] = r[i.b] >> (r[i.c] & 31); break;
    case OP_AND: r[i.a] = r[i.b] & r[i.c]; break;
    case OP_OR: r[i.a] = r[i.b] | r[i.c]; break;
    case OP_MOV: r[i.a] = r[i.b]; break;
    case OP_ADDK: r[i.a] += (uint32_t)(((i.b | ((uint32_t)i.c << 8)) ^ 0x8000u) - 0x8000u); break;
    case OP_JNZ: if (r[i.a]) pc = code + i.b; break;
    case OP_HALT: return r[i.a];
#ifdef WITH_GOTO
    default: goto bad;
#else
    default: return 0xdeadbeef;
#endif
    }
  }
#ifdef WITH_GOTO
bad:
  return 0xdeadbeef;
#endif
}

BENCH_EXPORT uint32_t bench_run(uint32_t n) {
  uint32_t h = 0;
  for (uint32_t k = 0; k < n; k++) h = mix32(h, run(prog, 100000 + k));
  return h;
}

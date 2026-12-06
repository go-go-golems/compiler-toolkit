// float.c — RV32F in hardware: arithmetic, sqrt, fused multiply-add, min/max, sign injection, comparisons and the
// conversions, on edge values and random ones; results as bit patterns.
#include "rt.h"
static float fv(uint32_t u) { union { uint32_t u; float f; } x = { u }; return x.f; }
static volatile uint32_t E[] = { 0, 0x80000000, 0x3f800000, 0xbf800000, 0x7f800000, 0xff800000, 0x7fc00000, 0x00000001,
  0x80000001, 0x007fffff, 0x00800000, 0x7f7fffff, 0xff7fffff, 0x3fc00000, 0x40490fdb, 0x4f000000, 0xcf000000,
  0x4f800000, 0x3effffff, 0x3f000000, 0x3f000001, 0x4b000001, 0xcb7fffff, 0x33800000, 0x0c000000 };
#define NE (sizeof E / sizeof E[0])
int main(void) {
  for (unsigned i = 0; i < NE + 10; i++) {
    float a = i < NE ? fv(E[i]) : fv(rnd());
    for (unsigned j = 0; j < NE + 4; j++) {
      float b = j < NE ? fv(E[j]) : fv(rnd() >> (j & 7));
      emit(fbits(a + b)); emit(fbits(a - b)); emit(fbits(a * b)); emit(fbits(a / b));
      if (a != 0 || b != 0) { emit(fbits(__builtin_fminf(a, b))); emit(fbits(__builtin_fmaxf(a, b))); } emit(fbits(__builtin_copysignf(a, b)));
      emit(a < b); emit(a <= b); emit(a == b);
      emit(fbits(__builtin_fmaf(a, b, fv(E[(i + j) % NE]))));
    }
    emit(fbits(__builtin_sqrtf(a))); emit(fbits(__builtin_fabsf(a))); emit(fbits(-a));
    if (a == a && a > -2147483648.0f && a < 2147483648.0f) emit((uint32_t)(int32_t)a);
    if (a == a && a > -1.0f && a < 4294967296.0f) emit((uint32_t)a);
    int32_t k = (int32_t)rnd() >> (i & 15);
    emit(fbits((float)k)); emit(fbits((float)(uint32_t)k));
  }
  return 0;
}

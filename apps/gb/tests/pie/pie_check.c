/* pie_check.c — the PIE renderer (runtime/ppu_span_pie.c) on the host: that file compiled with the PIE operations it
 * uses emulated in C (the meaning its self-test checks), then its self-test run: each operation against its assumed
 * meaning, and random VRAM, OAM, registers and spans drawn by ppu_span_words and by ppu_span_pie, compared. Also
 * checks that q3 is never written (ESP-IDF 5.4.2's lazy PIE context switch does not save it).
 *
 *   make pie-test                       (build/tests/pie_check 1 2000)
 *   build/tests/pie_check [SEED] [CASES]
 *
 * From: the lab's ticket GBRV-001, scripts/08-pie-span-host-check.c (unchanged below this comment).
 */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define PIE_EMULATE
static uint8_t Q[8][16], SARB;
static int q3_touched;
#define TOUCH(r) (q3_touched |= (r) == 3)
#define PIE_AND(d, a, b) do { TOUCH(d); for (int i_ = 0; i_ < 16; i_++) Q[d][i_] = Q[a][i_] & Q[b][i_]; } while (0)
#define PIE_OR(d, a, b) do { TOUCH(d); for (int i_ = 0; i_ < 16; i_++) Q[d][i_] = Q[a][i_] | Q[b][i_]; } while (0)
#define PIE_XOR(d, a, b) do { TOUCH(d); for (int i_ = 0; i_ < 16; i_++) Q[d][i_] = Q[a][i_] ^ Q[b][i_]; } while (0)
#define PIE_CMPEQ(d, a, b) \
  do { TOUCH(d); for (int i_ = 0; i_ < 16; i_++) Q[d][i_] = Q[a][i_] == Q[b][i_] ? 0xff : 0; } while (0)
#define PIE_CMPGT(d, a, b) \
  do { TOUCH(d); for (int i_ = 0; i_ < 16; i_++) Q[d][i_] = Q[a][i_] > Q[b][i_] ? 0xff : 0; } while (0)
#define PIE_CMPLT(d, a, b) \
  do { TOUCH(d); for (int i_ = 0; i_ < 16; i_++) Q[d][i_] = Q[a][i_] < Q[b][i_] ? 0xff : 0; } while (0)
/* bytes SAR.. of {b:a} into d, then a = b */
#define PIE_SRCQUP(d, a, b)                                                                                   \
  do { uint8_t t_[32]; TOUCH(d); TOUCH(a); memcpy(t_, Q[a], 16); memcpy(t_ + 16, Q[b], 16);                \
       for (int i_ = 0; i_ < 16; i_++) { Q[d][i_] = t_[SARB + i_]; } memcpy(Q[a], Q[b], 16); } while (0)
/* even bytes of {b:a} into a, odd ones into b */
#define PIE_UNZIP(a, b)                                                                                       \
  do { uint8_t t_[32]; TOUCH(a); TOUCH(b); memcpy(t_, Q[a], 16); memcpy(t_ + 16, Q[b], 16);                \
       for (int i_ = 0; i_ < 16; i_++) Q[a][i_] = t_[2 * i_], Q[b][i_] = t_[2 * i_ + 1]; } while (0)
#define PIE_LD(q, ptr) do { TOUCH(q); if ((uintptr_t)(ptr) & 15) abort(); memcpy(Q[q], (ptr), 16); } while (0)
#define PIE_ST(q, ptr) do { if ((uintptr_t)(ptr) & 15) abort(); memcpy((void *)(ptr), Q[q], 16); } while (0)
#define PIE_BC8(q, ptr) do { TOUCH(q); memset(Q[q], *(const uint8_t *)(ptr), 16); } while (0)
#define PIE_BC16(q, ptr)                                                                                      \
  do { TOUCH(q); if ((uintptr_t)(ptr) & 1) abort();                                                        \
       for (int i_ = 0; i_ < 16; i_++) Q[q][i_] = ((const uint8_t *)(ptr))[i_ & 1]; } while (0)
#define PIE_SAR(n) (SARB = (uint8_t)((n) & 15))

#include "ppu_span_pie.c"

int main(int argc, char **argv) {
  unsigned seed = argc > 1 ? (unsigned)strtoul(argv[1], 0, 0) : 1;
  int n = argc > 2 ? atoi(argv[2]) : 2000;
  int bad = ppu_span_pie_selftest(seed, n);
  printf("q3 %s\n", q3_touched ? "WRITTEN (must not be)" : "untouched");
  printf("%s\n", bad || q3_touched ? "FAIL" : "PASS");
  return bad || q3_touched;
}

/* 05-hexfloat-ldbl53.c — evidence for the diary (CTK-018 Step 5): musl floatscan.c hexfloat's digit loop and final
   rounding, transcribed with long double as double (LDBL_MANT_DIG 53), give 0x1p+0 for 0x1.0000000000000801p0 under
   gcc; the correctly rounded value is 0x1.0000000000001p+0. Build: gcc -O0 05-hexfloat-ldbl53.c -lm */
#include <stdio.h>
#include <stdint.h>
#include <math.h>
#define MANT 53
int main(void) {
  const char *digits = "10000000000000801";
  uint32_t x = 0; double y = 0, scale = 1, bias = 0; int gottail = 0; long long dc = 0, e2 = 0;
  for (const char *p = digits; *p; p++) {
    int d = *p - '0';
    if (dc < 8) x = x * 16 + d;
    else if (dc < MANT / 4 + 1) y += d * (scale /= 16);
    else if (d && !gottail) { y += 0.5 * scale; gottail = 1; }
    dc++;
  }
  e2 = 4 * 1 - 32; /* rp = 1 digit before the point: e2 = 4*rp - 32 */
  while (x < 0x80000000) { if (y >= 0.5) { x += x + 1; y += y - 1; } else { x += x; y += y; } e2--; }
  int bits = 53;
  if (bits < MANT) bias = copysign(scalbn(1, 32 + MANT - bits - 1), 1);
  y = bias + (double)x + y;
  y -= bias;
  printf("%a\n", scalbn(y, e2));
  return 0;
}

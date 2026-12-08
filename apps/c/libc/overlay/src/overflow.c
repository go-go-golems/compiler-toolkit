/* overflow.c — the library helper behind GCC's overflow builtins, which ctk-c lowers to a call (the overlay of wasi-libc).

   __ctk_overflow(op, a, a_signed, b, b_signed, res, size, res_signed) is __builtin_{add,sub,mul}_overflow: the exact
   result of a + b, a - b or a * b (op 0, 1, 2) over the operands' values (each passed as 64 bits, with whether its type
   is signed), stored through `res` (when not null) converted to an integer of `size` bytes, signed or not, as a cast
   would; the result is 1 when the exact value does not fit that type. The arithmetic is on sign and magnitude, with a
   128-bit magnitude for products. */
#include <stdint.h>

int __ctk_overflow(int op, unsigned long long a, int as, unsigned long long b, int bs, void *res, int size, int rs) {
  int an = as && (long long)a < 0, bn = bs && (long long)b < 0;
  unsigned long long am = an ? -a : a, bm = bn ? -b : b;
  unsigned long long hi = 0, lo;
  int neg;
  if (op == 2) {
    /* 64 x 64 -> 128 bits, in 32-bit halves */
    unsigned long long a0 = am & 0xffffffffu, a1 = am >> 32, b0 = bm & 0xffffffffu, b1 = bm >> 32;
    unsigned long long p00 = a0 * b0, p01 = a0 * b1, p10 = a1 * b0, p11 = a1 * b1;
    unsigned long long mid = (p00 >> 32) + (p01 & 0xffffffffu) + (p10 & 0xffffffffu);
    lo = (p00 & 0xffffffffu) | (mid << 32);
    hi = p11 + (p01 >> 32) + (p10 >> 32) + (mid >> 32);
    neg = an ^ bn;
  } else {
    if (op == 1) bn = !bn; /* a - b = a + (-b) */
    if (an == bn) {
      lo = am + bm;
      hi = lo < am;
      neg = an;
    } else if (am >= bm) {
      lo = am - bm;
      neg = an;
    } else {
      lo = bm - am;
      neg = bn;
    }
  }
  if (!hi && !lo) neg = 0;
  int bits = size * 8, ovf;
  if (hi) ovf = 1;
  else if (rs) {
    /* a signed type of `bits` bits holds magnitudes up to 2^(bits-1) - 1, and 2^(bits-1) when negative */
    unsigned long long lim = 1ull << (bits - 1);
    ovf = neg ? lo > lim : lo >= lim;
  } else
    ovf = neg || (bits < 64 && lo >> bits);
  unsigned long long v = neg ? -lo : lo;
  if (res) switch (size) {
    case 1: *(uint8_t *)res = (uint8_t)v; break;
    case 2: *(uint16_t *)res = (uint16_t)v; break;
    case 4: *(uint32_t *)res = (uint32_t)v; break;
    default: *(uint64_t *)res = v; break;
    }
  return ovf;
}

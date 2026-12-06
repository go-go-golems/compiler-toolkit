/* strtod.c — strtod, strtof, strtold: decimal and hexadecimal text to the nearest double (or float), correctly
 * rounded with ties to even.
 *
 * Decimal: the significant digits D (at most 800 kept; a dropped non-zero digit leaves a sticky 1 after them, which
 * cannot change a rounding decision, since a halfway point between two doubles has at most 768 significant digits)
 * and an exponent E make the value X = D * 10^E = L / R with the integers L = D * 10^max(E,0) and R = 10^max(-E,0).
 * A first candidate comes from the top 64 bits of L and R (within a few units in the last place); then the candidate
 * is checked exactly against the halfway points to its neighbours, by comparing L * 2^a with h * R * 2^b in
 * multi-word integers, and moved one unit at a time until X lies between them. Hexadecimal input is exact binary and
 * is rounded directly.
 */
#include <ctype.h>
#include <errno.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

/* ------------------------------------------------------------------ multi-word integers, base 2^32 */
#define BL 210
typedef struct {
  uint32_t w[BL];
  int n; /* limbs in use; w[n-1] != 0 unless n == 0 */
} big;

static void big_set(big *a, uint64_t v) {
  a->n = 0;
  while (v) {
    a->w[a->n++] = (uint32_t)v;
    v >>= 32;
  }
}

static void big_mul_small(big *a, uint32_t f) {
  uint64_t c = 0;
  for (int i = 0; i < a->n; i++) {
    uint64_t t = (uint64_t)a->w[i] * f + c;
    a->w[i] = (uint32_t)t;
    c = t >> 32;
  }
  if (c) a->w[a->n++] = (uint32_t)c;
}

static void big_add_small(big *a, uint32_t v) {
  uint64_t c = v;
  for (int i = 0; i < a->n && c; i++) {
    uint64_t t = (uint64_t)a->w[i] + c;
    a->w[i] = (uint32_t)t;
    c = t >> 32;
  }
  if (c) a->w[a->n++] = (uint32_t)c;
}

static void big_pow10(big *a, int k) {
  for (; k >= 9; k -= 9) big_mul_small(a, 1000000000u);
  static const uint32_t P10[9] = {1, 10, 100, 1000, 10000, 100000, 1000000, 10000000, 100000000};
  if (k) big_mul_small(a, P10[k]);
}

static void big_shl(big *a, int s) {
  if (!a->n || !s) return;
  int limbs = s / 32, bits = s % 32;
  if (bits) {
    uint32_t c = 0;
    for (int i = 0; i < a->n; i++) {
      uint32_t x = a->w[i];
      a->w[i] = (x << bits) | c;
      c = x >> (32 - bits);
    }
    if (c) a->w[a->n++] = c;
  }
  if (limbs) {
    for (int i = a->n - 1; i >= 0; i--) a->w[i + limbs] = a->w[i];
    for (int i = 0; i < limbs; i++) a->w[i] = 0;
    a->n += limbs;
  }
}

/* a = b * v for a 64-bit v */
static void big_mul_u64(big *a, const big *b, uint64_t v) {
  big hi = *b;
  *a = *b;
  big_mul_small(a, (uint32_t)v);
  if (v >> 32) {
    big_mul_small(&hi, (uint32_t)(v >> 32));
    big_shl(&hi, 32);
    /* a += hi */
    uint64_t c = 0;
    int n = a->n > hi.n ? a->n : hi.n;
    for (int i = 0; i < n; i++) {
      uint64_t t = (uint64_t)(i < a->n ? a->w[i] : 0) + (i < hi.n ? hi.w[i] : 0) + c;
      a->w[i] = (uint32_t)t;
      c = t >> 32;
    }
    a->n = n;
    if (c) a->w[a->n++] = (uint32_t)c;
  }
}

static int big_cmp(const big *a, const big *b) {
  if (a->n != b->n) return a->n < b->n ? -1 : 1;
  for (int i = a->n - 1; i >= 0; i--)
    if (a->w[i] != b->w[i]) return a->w[i] < b->w[i] ? -1 : 1;
  return 0;
}

static int big_bits(const big *a) { return a->n ? 32 * a->n - __builtin_clz(a->w[a->n - 1]) : 0; }

/* the top 64 bits of a (a has at least one bit) */
static uint64_t big_top64(const big *a) {
  int nb = big_bits(a);
  uint64_t r = 0;
  for (int i = 0; i < 64; i++) {
    int bit = nb - 1 - i;
    r <<= 1;
    if (bit >= 0 && (a->w[bit / 32] >> (bit % 32)) & 1) r |= 1;
  }
  return r;
}

/* ------------------------------------------------------------------ the target format */
typedef struct {
  int mant; /* significand bits, the hidden one included: 53 or 24 */
  int emin; /* the exponent of the subnormals' unit: -1074 or -149 */
  int emax; /* the largest exponent of a unit (2^emax * (2^mant - 1) is the largest finite value) */
} format;
static const format DOUBLE = {53, -1074, 971};
static const format FLOAT = {24, -149, 104};

/* a value of the format: m * 2^e with m < 2^mant; m >= 2^(mant-1) unless e == emin (subnormal or zero) */
typedef struct {
  uint64_t m;
  int e;
  int inf;
  int inexact; /* set when the result is subnormal or zero: whether it differs from the input (errno ERANGE) */
} fval;

static void next_up(fval *v, const format *f) {
  v->m++;
  if (v->m == 1ull << f->mant) {
    v->m >>= 1;
    v->e++;
    if (v->e > f->emax) v->inf = 1;
  }
}

static void next_down(fval *v, const format *f) {
  if (v->m == 1ull << (f->mant - 1) && v->e > f->emin) {
    v->m = (1ull << f->mant) - 1;
    v->e--;
  } else
    v->m--;
}

/* compare X = L / R with h * 2^he */
static int cmp_x(const big *L, const big *R, uint64_t h, int he) {
  big a = *L, b;
  big_mul_u64(&b, R, h);
  if (he < 0) big_shl(&a, -he);
  else big_shl(&b, he);
  return big_cmp(&a, &b);
}

/* the value of the format nearest to L / R (L > 0) */
static fval nearest_(const big *L, const big *R, const format *f) {
  /* the first candidate: X ≈ (top64(L) / top64(R)) * 2^(bits(L) - bits(R)) */
  double q = (double)big_top64(L) / (double)big_top64(R); /* in (0.5, 2) */
  int k = big_bits(L) - big_bits(R);
  if (q >= 1) {
    q /= 2;
    k++;
  } /* q in [0.5, 1): X ≈ q * 2^k */
  fval v = {0, 0, 0, 0};
  int e = k - f->mant; /* the unit's exponent when the leading bit is 2^(k-1) */
  uint64_t m = (uint64_t)(q * (double)(1ull << f->mant) + 0.5);
  if (m >= 1ull << f->mant) {
    m >>= 1;
    e++;
  }
  if (e > f->emax) {
    m = (1ull << f->mant) - 1;
    e = f->emax;
  } else if (e < f->emin) {
    int sh = f->emin - e;
    m = sh >= 64 ? 0 : m >> sh;
    e = f->emin;
  }
  v.m = m;
  v.e = e;
  for (int iter = 0; iter < 200; iter++) {
    /* the halfway point above v: (2m + 1) * 2^(e-1) */
    int c = cmp_x(L, R, 2 * v.m + 1, v.e - 1);
    if (c > 0) {
      next_up(&v, f);
      if (v.inf) return v;
      continue;
    }
    if (c == 0) {
      if (v.m & 1) next_up(&v, f);
      return v;
    }
    if (v.m == 0) return v;
    /* the halfway point below v: half the gap to the value below */
    int pow2 = v.m == 1ull << (f->mant - 1) && v.e > f->emin;
    int d = pow2 ? cmp_x(L, R, 4 * v.m - 1, v.e - 2) : cmp_x(L, R, 2 * v.m - 1, v.e - 1);
    if (d < 0) {
      next_down(&v, f);
      continue;
    }
    if (d == 0 && !pow2 && (v.m & 1)) next_down(&v, f);
    return v;
  }
  return v;
}

static fval nearest(const big *L, const big *R, const format *f) {
  fval v = nearest_(L, R, f);
  if (!v.inf && v.m < 1ull << (f->mant - 1)) v.inexact = cmp_x(L, R, v.m, v.e) != 0;
  return v;
}

/* m * 2^e2 (m != 0), and `sticky` when non-zero bits were dropped below m: rounded to the format */
static fval round_bin(uint64_t m, int e2, int sticky, const format *f) {
  fval v = {0, 0, 0, 0};
  while (!(m >> 63)) {
    m <<= 1;
    e2--;
  }
  /* m * 2^e2 with bit 63 set: the unit of the result is 2^(e2 + 64 - mant), or emin for subnormals */
  int ue = e2 + 64 - f->mant;
  if (ue < f->emin) ue = f->emin;
  int drop = ue - e2; /* bits of m below the unit */
  uint64_t q, rem, half;
  if (drop >= 64) {
    q = 0;
    rem = drop == 64 ? m : 0;
    half = drop == 64 ? 1ull << 63 : 0;
    sticky |= drop > 64;
    if (drop > 64) {
      /* far below half of the smallest unit */
      v.m = 0;
      v.e = f->emin;
      v.inexact = 1;
      return v;
    }
  } else {
    q = m >> drop;
    rem = m & ((1ull << drop) - 1);
    half = drop ? 1ull << (drop - 1) : 0;
  }
  v.inexact = (drop && rem) || sticky;
  if (drop && (rem > half || (rem == half && (sticky || (q & 1))))) q++;
  v.m = q;
  v.e = ue;
  if (v.m == 1ull << f->mant) {
    v.m >>= 1;
    v.e++;
  }
  if (v.e > f->emax) v.inf = 1;
  return v;
}

/* ------------------------------------------------------------------ parsing */
#define MAXD 800

static int lower_is(const char *s, const char *word) {
  for (; *word; s++, word++)
    if ((*s | 32) != *word) return 0;
  return 1;
}

static int hexval(int c) {
  if ((unsigned)c - '0' < 10) return c - '0';
  if ((unsigned)(c | 32) - 'a' < 6) return (c | 32) - 'a' + 10;
  return -1;
}

/* parse s; *neg, the kind of value (0 zero, 1 finite, 2 inf, 3 nan), and the rounded value in the format */
static fval parse(const char *s, char **end, const format *f, int *neg, int *kind) {
  const char *p = s;
  fval v = {0, f->emin, 0, 0};
  *neg = 0;
  *kind = 0;
  if (end) *end = (char *)s;
  while (isspace((unsigned char)*p)) p++;
  if (*p == '+' || *p == '-') *neg = *p++ == '-';
  if (lower_is(p, "inf")) {
    p += lower_is(p, "infinity") ? 8 : 3;
    *kind = 2;
    if (end) *end = (char *)p;
    return v;
  }
  if (lower_is(p, "nan")) {
    p += 3;
    if (*p == '(') {
      const char *q = p + 1;
      while (isalnum((unsigned char)*q) || *q == '_') q++;
      if (*q == ')') p = q + 1;
    }
    *kind = 3;
    if (end) *end = (char *)p;
    return v;
  }
  if (p[0] == '0' && (p[1] | 32) == 'x' && (hexval((unsigned char)p[2]) >= 0 || (p[2] == '.' && hexval((unsigned char)p[3]) >= 0))) {
    p += 2;
    uint64_t m = 0;
    int e2 = 0, sticky = 0, any = 0, point = 0;
    for (;; p++) {
      int h;
      if (*p == '.' && !point) {
        point = 1;
        continue;
      }
      if ((h = hexval((unsigned char)*p)) < 0) break;
      any = 1;
      if (m >> 60) {
        sticky |= h != 0;
        if (!point) e2 += 4;
      } else {
        m = m << 4 | (uint64_t)h;
        if (point) e2 -= 4;
      }
    }
    if ((*p | 32) == 'p') {
      const char *q = p + 1;
      int en = 0, eneg = 0;
      if (*q == '+' || *q == '-') eneg = *q++ == '-';
      if ((unsigned)*q - '0' < 10) {
        while ((unsigned)*q - '0' < 10) {
          if (en < 100000) en = en * 10 + (*q - '0');
          q++;
        }
        e2 += eneg ? -en : en;
        p = q;
      }
    }
    if (end) *end = (char *)p;
    if (!any || !m) return v;
    *kind = 1;
    return round_bin(m, e2, sticky, f);
  }
  /* decimal */
  char d[MAXD + 1];
  int nd = 0, any = 0, point = 0, pointpos = 0, dropped = 0;
  for (;; p++) {
    if (*p == '.' && !point) {
      point = 1;
      continue;
    }
    if ((unsigned)*p - '0' >= 10) break;
    any = 1;
    if (*p == '0' && nd == 0) {
      if (point) pointpos--;
      continue;
    }
    if (nd < MAXD) d[nd++] = *p;
    else dropped |= *p != '0';
    if (!point) pointpos++;
  }
  if (!any) return v;
  if ((*p | 32) == 'e') {
    const char *q = p + 1;
    int en = 0, eneg = 0;
    if (*q == '+' || *q == '-') eneg = *q++ == '-';
    if ((unsigned)*q - '0' < 10) {
      while ((unsigned)*q - '0' < 10) {
        if (en < 100000) en = en * 10 + (*q - '0');
        q++;
      }
      pointpos += eneg ? -en : en;
      p = q;
    }
  }
  if (end) *end = (char *)p;
  if (!nd) return v;
  *kind = 1;
  if (dropped) d[nd++] = '1';
  /* X = 0.d * 10^pointpos */
  if (pointpos > 310) {
    v.inf = 1;
    return v;
  }
  if (pointpos < -330) {
    v.inexact = 1;
    return v;
  }
  int E = pointpos - nd;
  big L, R;
  big_set(&L, 0);
  for (int i = 0; i < nd; i++) {
    big_mul_small(&L, 10);
    big_add_small(&L, (uint32_t)(d[i] - '0'));
  }
  big_set(&R, 1);
  if (E >= 0) big_pow10(&L, E);
  else big_pow10(&R, -E);
  return nearest(&L, &R, f);
}

double strtod(const char *restrict s, char **restrict end) {
  int neg, kind;
  fval v = parse(s, end, &DOUBLE, &neg, &kind);
  uint64_t bits;
  if (kind == 3) bits = 0x7ff8000000000000ull;
  else if (kind == 2 || v.inf) {
    if (kind == 1) errno = ERANGE;
    bits = 0x7ff0000000000000ull;
  } else if (v.m < 1ull << 52) {
    if (kind == 1 && v.inexact) errno = ERANGE;
    bits = v.m;
  } else
    bits = ((uint64_t)(v.e + 1075) << 52) | (v.m & ((1ull << 52) - 1));
  if (neg) bits |= 1ull << 63;
  double r;
  memcpy(&r, &bits, 8);
  return r;
}

float strtof(const char *restrict s, char **restrict end) {
  int neg, kind;
  fval v = parse(s, end, &FLOAT, &neg, &kind);
  uint32_t bits;
  if (kind == 3) bits = 0x7fc00000u;
  else if (kind == 2 || v.inf) {
    if (kind == 1) errno = ERANGE;
    bits = 0x7f800000u;
  } else if (v.m < 1u << 23) {
    if (kind == 1 && v.inexact) errno = ERANGE;
    bits = (uint32_t)v.m;
  } else
    bits = ((uint32_t)(v.e + 150) << 23) | (uint32_t)(v.m & ((1u << 23) - 1));
  if (neg) bits |= 1u << 31;
  float r;
  memcpy(&r, &bits, 4);
  return r;
}

#if __SIZEOF_LONG_DOUBLE__ == 8
long double strtold(const char *restrict s, char **restrict end) { return strtod(s, end); }
#endif

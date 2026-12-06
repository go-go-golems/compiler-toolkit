/* chacha20: i32 add, xor and rotate (ARX) on sixteen words held in registers, then little-endian loads and stores.
 * The ChaCha20 block function and encryption as specified in RFC 8439, written from the specification. Each pass
 * encrypts a 16 KiB buffer in place with a block counter that keeps increasing. */
#include "bench.h"

#ifndef BUF_SIZE /* -DBUF_SIZE=... picks another buffer size */
#define BUF_SIZE 16384
#endif

static uint8_t buf[BUF_SIZE];

static inline uint32_t rotl(uint32_t x, uint32_t k) { return (x << k) | (x >> (32 - k)); }

#define QR(a, b, c, d)                                                                                                 \
  a += b; d ^= a; d = rotl(d, 16);                                                                                     \
  c += d; b ^= c; b = rotl(b, 12);                                                                                     \
  a += b; d ^= a; d = rotl(d, 8);                                                                                      \
  c += d; b ^= c; b = rotl(b, 7);

static inline uint32_t load32_le(const uint8_t *p) {
  return (uint32_t)p[0] | (uint32_t)p[1] << 8 | (uint32_t)p[2] << 16 | (uint32_t)p[3] << 24;
}

static inline void store32_le(uint8_t *p, uint32_t v) {
  p[0] = (uint8_t)v;
  p[1] = (uint8_t)(v >> 8);
  p[2] = (uint8_t)(v >> 16);
  p[3] = (uint8_t)(v >> 24);
}

static void block(uint32_t out[16], const uint32_t in[16]) {
  uint32_t x0 = in[0], x1 = in[1], x2 = in[2], x3 = in[3], x4 = in[4], x5 = in[5], x6 = in[6], x7 = in[7];
  uint32_t x8 = in[8], x9 = in[9], x10 = in[10], x11 = in[11], x12 = in[12], x13 = in[13], x14 = in[14], x15 = in[15];
  for (int i = 0; i < 10; i++) {
    QR(x0, x4, x8, x12) QR(x1, x5, x9, x13) QR(x2, x6, x10, x14) QR(x3, x7, x11, x15)
    QR(x0, x5, x10, x15) QR(x1, x6, x11, x12) QR(x2, x7, x8, x13) QR(x3, x4, x9, x14)
  }
  out[0] = x0 + in[0]; out[1] = x1 + in[1]; out[2] = x2 + in[2]; out[3] = x3 + in[3];
  out[4] = x4 + in[4]; out[5] = x5 + in[5]; out[6] = x6 + in[6]; out[7] = x7 + in[7];
  out[8] = x8 + in[8]; out[9] = x9 + in[9]; out[10] = x10 + in[10]; out[11] = x11 + in[11];
  out[12] = x12 + in[12]; out[13] = x13 + in[13]; out[14] = x14 + in[14]; out[15] = x15 + in[15];
}

/* Encrypts (or decrypts) len bytes in place, len a multiple of 64. */
static void chacha20_xor(uint8_t *p, uint32_t len, const uint8_t key[32], uint32_t counter, const uint8_t nonce[12]) {
  uint32_t st[16], ks[16];
  st[0] = 0x61707865;
  st[1] = 0x3320646e;
  st[2] = 0x79622d32;
  st[3] = 0x6b206574;
  for (int i = 0; i < 8; i++) st[4 + i] = load32_le(key + 4 * i);
  st[12] = counter;
  for (int i = 0; i < 3; i++) st[13 + i] = load32_le(nonce + 4 * i);
  for (uint32_t off = 0; off < len; off += 64) {
    block(ks, st);
    for (int i = 0; i < 16; i++) store32_le(p + off + 4 * i, load32_le(p + off + 4 * i) ^ ks[i]);
    st[12]++;
  }
}

/* n: the number of 16 KiB encryptions. */
BENCH_EXPORT uint32_t bench_run(uint32_t n) {
  uint8_t key[32], nonce[12];
  for (int i = 0; i < 32; i++) key[i] = (uint8_t)i;
  for (int i = 0; i < 12; i++) nonce[i] = (uint8_t)(i == 3 ? 0x09 : i == 7 ? 0x4a : 0);
  uint32_t seed = 0x9e3779b9;
  for (uint32_t i = 0; i < BUF_SIZE; i++) buf[i] = (uint8_t)xorshift32(&seed);
  uint32_t h = 0;
  for (uint32_t r = 0; r < n; r++) {
    chacha20_xor(buf, BUF_SIZE, key, 1 + r * (BUF_SIZE / 64), nonce);
    h = mix32(h, load32_le(buf + ((r * 64) & (BUF_SIZE - 1))));
  }
  for (uint32_t i = 0; i < BUF_SIZE; i += 4) h = mix32(h, load32_le(buf + i));
  return h;
}

#ifdef BENCH_SELFTEST
SELFTEST_EXPORT uint32_t bench_selftest(void) {
  /* RFC 8439, section 2.3.2: key 00..1f, nonce 00:00:00:09:00:00:00:4a:00:00:00:00, block counter 1. */
  uint32_t f = 0, st[16], out[16];
  st[0] = 0x61707865;
  st[1] = 0x3320646e;
  st[2] = 0x79622d32;
  st[3] = 0x6b206574;
  for (uint32_t i = 0; i < 8; i++) st[4 + i] = (4 * i) | (4 * i + 1) << 8 | (4 * i + 2) << 16 | (4 * i + 3) << 24;
  st[12] = 1;
  st[13] = 0x09000000;
  st[14] = 0x4a000000;
  st[15] = 0;
  block(out, st);
  EXPECT(f, out[0] == 0xe4e7f110 && out[1] == 0x15593bd1 && out[14] == 0xe883d0cb && out[15] == 0x4e3c50a2);
  return f;
}
#endif

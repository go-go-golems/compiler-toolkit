/* gb_image.c — code images: checking, relocation and block tables (the format is in gb_image.h). */
#include "gb_image.h"

#include <stdio.h>
#include <string.h>

#include "gb_abi.h"

static uint32_t rd16(const uint8_t *p) { return (uint32_t)p[0] | (uint32_t)p[1] << 8; }
static uint32_t rd32(const uint8_t *p) { return rd16(p) | rd16(p + 2) << 16; }
static void wr32(uint8_t *p, uint32_t w) {
  p[0] = (uint8_t)w;
  p[1] = (uint8_t)(w >> 8);
  p[2] = (uint8_t)(w >> 16);
  p[3] = (uint8_t)(w >> 24);
}

uint32_t gbi_crc32(uint32_t crc, const uint8_t *p, uint32_t n) {
  uint32_t c = ~crc;
  for (uint32_t i = 0; i < n; i++) {
    c ^= p[i];
    for (int k = 0; k < 8; k++) c = (c >> 1) ^ (0xedb88320u & (0u - (c & 1)));
  }
  return ~c;
}

/* a table of `count` entries of `size` bytes at `off`, inside the file and after the header */
static int inside(uint32_t file, uint32_t off, uint32_t count, uint32_t size) {
  uint64_t end = (uint64_t)off + (uint64_t)count * size;
  return off >= GBI_HEADER && end <= file;
}

/* the width a relocation of each kind covers */
static uint32_t width(uint32_t kind) { return kind == GBI_CALL ? 8 : 4; }

static const char *check_reloc(const gbi_image *im, const uint8_t *r, uint32_t *next) {
  uint32_t at = rd32(r), kind = r[4], sym = r[5], value = rd32(r + 8);
  if (kind < GBI_CALL || kind > GBI_ABS32) return "a relocation of an unknown kind";
  if (rd16(r + 6)) return "a relocation with a nonzero reserved field";
  if (at < *next) return "relocations out of order or overlapping";
  if ((uint64_t)at + width(kind) > im->code_len) return "a relocation outside the code";
  if (at & ((kind == GBI_ABS32 || !(im->flags & 1)) ? 3u : 1u)) return "a relocation at a misaligned place";
  *next = at + width(kind);
  const uint8_t *p = im->code + at;
  uint32_t w = rd32(p);
  switch (kind) {
  case GBI_CALL: {
    uint32_t w1 = rd32(p + 4);
    if (sym >= 2u) return "a call of an unknown runtime function";
    if ((w & 0x7f) != 0x17 || (w & 0xfffff000u)) return "a call relocation not on an auipc with a zero immediate";
    if ((w1 & 0x707f) != 0x67 || (w1 & 0xfff00000u)) return "a call relocation without a jalr with a zero immediate";
    if (((w >> 7) & 31) != ((w1 >> 15) & 31)) return "a call relocation whose jalr does not use the auipc's register";
    if (value) return "a call relocation with a value";
    break;
  }
  case GBI_HI20:
    if ((w & 0x7f) != 0x37 || (w & 0xfffff000u)) return "a hi20 relocation not on a lui with a zero immediate";
    break;
  case GBI_LO12:
    if (((w & 0x707f) != 0x13 && (w & 0x7f) != 0x03) || (w & 0xfff00000u))
      return "a lo12 relocation not on an addi or a load with a zero immediate";
    break;
  case GBI_ABS32:
    if (w) return "an abs32 relocation on a nonzero word";
    break;
  }
  if (kind != GBI_CALL && (sym || value >= im->code_len)) return "a relocation to an address outside the code";
  return NULL;
}

const char *gbi_open(gbi_image *im, const uint8_t *f, uint32_t size) {
  memset(im, 0, sizeof *im);
  if (size < GBI_HEADER || memcmp(f, "GBRVIMG\0", 8)) return "not a code image (no GBRVIMG header)";
  if (rd32(f + 8) != GBI_VERSION) return "a code image of another format version";
  if (rd32(f + 12) != GBI_HEADER) return "a code image header of another size";
  if (rd32(f + 16) != size) return "the file size differs from the image's (truncated?)";
  if (gbi_crc32(0, f + 24, size - 24) != rd32(f + 20)) return "the image's CRC does not match (damaged)";
  for (uint32_t o = 84; o < GBI_HEADER; o += 4)
    if (rd32(f + o)) return "nonzero reserved header fields";
  im->file = f;
  im->size = size;
  im->version = rd32(f + 8);
  im->flags = rd32(f + 24);
  im->rom_crc32 = rd32(f + 28);
  im->nbanks = rd32(f + 32);
  if (im->flags & ~1u) return "unknown image flags";
  if (im->nbanks < 2 || im->nbanks > 512) return "a ROM bank count out of range";
  uint32_t abi_off = rd32(f + 36), info_off = rd32(f + 44), code_off = rd32(f + 52);
  im->abi_len = rd32(f + 40);
  im->info_len = rd32(f + 48);
  im->code_len = rd32(f + 56);
  uint32_t regions_off = rd32(f + 60), blocks_off = rd32(f + 68), relocs_off = rd32(f + 76);
  im->nregions = rd32(f + 64);
  im->nblocks = rd32(f + 72);
  im->nrelocs = rd32(f + 80);
  if (!inside(size, abi_off, im->abi_len, 1) || !inside(size, info_off, im->info_len, 1) ||
      !inside(size, code_off, im->code_len, 1) || !inside(size, regions_off, im->nregions, 16) ||
      !inside(size, blocks_off, im->nblocks, 12) || !inside(size, relocs_off, im->nrelocs, 12))
    return "a section outside the file";
  im->abi = (const char *)f + abi_off;
  im->info = (const char *)f + info_off;
  im->code = f + code_off;
  im->regions = f + regions_off;
  im->blocks = f + blocks_off;
  im->relocs = f + relocs_off;
  if (im->code_len & 3) return "code of a length that is not a multiple of 4";
  /* regions: in order, 4-aligned, inside the code; each function inside its region */
  uint32_t end = 0;
  for (uint32_t k = 0; k < im->nregions; k++) {
    const uint8_t *r = im->regions + 16 * k;
    uint32_t off = rd32(r), len = rd32(r + 4), fn = rd32(r + 8), nb = rd32(r + 12);
    if ((off & 3) || off < end || (uint64_t)off + len > im->code_len) return "a region outside the code or out of order";
    if (fn < off || fn >= off + len || (fn & 1)) return "a region's function outside the region";
    if (!nb) return "a region without blocks";
    end = off + len;
  }
  /* blocks: sorted, unique, in the ROM, each naming a region and an entry of it */
  for (uint32_t i = 0; i < im->nblocks; i++) {
    const uint8_t *b = im->blocks + 12 * i;
    uint32_t bank = rd16(b), pc = rd16(b + 2), entry = rd16(b + 6), region = rd32(b + 8);
    if (bank >= im->nbanks || pc >= 0x8000 || (pc < 0x4000 && bank)) return "a block outside the ROM";
    if (region >= im->nregions || entry >= rd32(im->regions + 16 * region + 12)) return "a block of no region";
    if (i) {
      const uint8_t *p = b - 12;
      uint32_t pb = rd16(p), pp = rd16(p + 2);
      if (pb > bank || (pb == bank && pp >= pc)) return "blocks out of order or repeated";
    }
  }
  uint32_t next = 0;
  for (uint32_t i = 0; i < im->nrelocs; i++) {
    const char *e = check_reloc(im, im->relocs + 12 * i, &next);
    if (e) return e;
  }
  return NULL;
}

/* ------------------------------------------------------------------ the ABI string */
typedef struct {
  char *buf;
  uint32_t n, len;
} sb_t;
static void put(sb_t *s, const char *t) {
  for (; *t; t++, s->len++)
    if (s->len + 1 < s->n) s->buf[s->len] = *t;
}
static void putu(sb_t *s, unsigned long v) {
  char t[24];
  snprintf(t, sizeof t, "%lu", v);
  put(s, t);
}

uint32_t gbi_abi(char *buf, uint32_t n) {
  sb_t s = {buf, n, 0};
#define FIELD(name, v)                                                                                               \
  put(&s, #name "=");                                                                                                \
  putu(&s, (unsigned long)(v));                                                                                      \
  put(&s, ";");
  GB_ABI_FIELDS(FIELD)
#undef FIELD
  put(&s, "syms=");
  const char *sep = "";
#define SYM(name)                                                                                                    \
  put(&s, sep);                                                                                                      \
  put(&s, #name);                                                                                                    \
  sep = ",";
  GB_ABI_SYMS(SYM)
#undef SYM
  (void)sep;
  if (n) buf[s.len < n ? s.len : n - 1] = 0;
  return s.len;
}

const char *gbi_check_abi(const gbi_image *im, const char *abi, char *msg, uint32_t n) {
  uint32_t len = (uint32_t)strlen(abi);
  if (len == im->abi_len && !memcmp(abi, im->abi, len)) return NULL;
  /* the first ';'-separated entry that differs */
  uint32_t i = 0, a = 0;
  while (i < len && i < im->abi_len && abi[i] == im->abi[i]) {
    if (abi[i] == ';') a = i + 1;
    i++;
  }
  uint32_t ea = a, eb = a;
  while (ea < im->abi_len && im->abi[ea] != ';') ea++;
  while (eb < len && abi[eb] != ';') eb++;
  if (msg && n)
    snprintf(msg, n, "compiled for another runtime: the image has \"%.*s\", this runtime \"%.*s\"", (int)(ea - a),
             im->abi + a, (int)(eb - a), abi + a);
  return msg && n ? msg : "compiled for another runtime";
}

const char *gbi_check_rom(const gbi_image *im, uint32_t rom_crc32, uint32_t nbanks) {
  if (im->rom_crc32 != rom_crc32) return "compiled from another ROM (CRC differs)";
  if (im->nbanks != nbanks) return "compiled from a ROM of another size";
  return NULL;
}

/* ------------------------------------------------------------------ placing the code */
void gbi_relocate(const gbi_image *im, uint8_t *dst, uint32_t base, const uint32_t *syms) {
  memcpy(dst, im->code, im->code_len);
  for (uint32_t i = 0; i < im->nrelocs; i++) {
    const uint8_t *r = im->relocs + 12 * i;
    uint32_t at = rd32(r), kind = r[4], value = rd32(r + 8);
    uint8_t *p = dst + at;
    uint32_t t = base + value; /* the address the field holds (HI20, LO12, ABS32) */
    switch (kind) {
    case GBI_CALL: {
      uint32_t off = syms[r[5]] - (base + at);
      wr32(p, rd32(p) | (((off + 0x800u) >> 12) << 12));
      wr32(p + 4, rd32(p + 4) | (off & 0xfffu) << 20);
      break;
    }
    case GBI_HI20: wr32(p, rd32(p) | (((t + 0x800u) >> 12) << 12)); break;
    case GBI_LO12: wr32(p, rd32(p) | (t & 0xfffu) << 20); break;
    case GBI_ABS32: wr32(p, t); break;
    }
  }
}

void gbi_blocks(const gbi_image *im, uintptr_t base, gb_block_ent *ents, gb_bank_blocks *banks) {
  for (uint32_t k = 0; k < im->nbanks; k++) {
    banks[k].ents = ents;
    banks[k].n = 0;
  }
  for (uint32_t i = 0; i < im->nblocks; i++) {
    const uint8_t *b = im->blocks + 12 * i;
    uint32_t bank = rd16(b);
    ents[i].pc = (uint16_t)rd16(b + 2);
    ents[i].maxcyc = (uint16_t)rd16(b + 4);
    ents[i].entry = (uint16_t)rd16(b + 6);
    ents[i].fn = (gb_block_fn)(base + rd32(im->regions + 16 * rd32(b + 8) + 8));
    if (!banks[bank].n) banks[bank].ents = &ents[i];
    banks[bank].n++;
  }
}

void gbi_info(const gbi_image *im, char *buf, uint32_t n) {
  if (!n) return;
  uint32_t k = im->info_len < n - 1 ? im->info_len : n - 1;
  memcpy(buf, im->info, k);
  buf[k] = 0;
}

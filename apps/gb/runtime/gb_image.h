/* gb_image.h — code images: a game's compiled regions as one file, made on the host (compiler/image.js, `gbrv image`)
 * and loaded by the firmware at whatever address its code cache has. This half is portable C: it checks a file,
 * relocates its code to an address and builds the block tables; the firmware supplies the memory.
 *
 * Format, version 1. Little-endian; offsets from the start of the file.
 *
 *   header, 96 bytes
 *     0  char[8]  magic "GBRVIMG\0"
 *     8  u32      version (1)
 *    12  u32      header size (96)
 *    16  u32      file size
 *    20  u32      CRC-32 (IEEE) of bytes [24, file size)
 *    24  u32      flags: bit 0 = the code uses compressed instructions (RVC)
 *    28  u32      CRC-32 of the ROM the code was compiled from
 *    32  u32      the ROM's banks (size / 16 KiB)
 *    36  u32 x2   ABI string: offset, length. What the code bakes in (gb_abi.h), as gbi_abi() formats it; the loader
 *                 refuses an image whose string is not the runtime's
 *    44  u32 x2   info string: offset, length. "game=...;compiler=...;..." for people; not checked
 *    52  u32 x2   code: offset, length
 *    60  u32 x2   regions: offset, count; 16 bytes each:
 *                   u32 code offset (4-aligned), u32 code length, u32 function offset (in the code), u32 blocks
 *    68  u32 x2   blocks: offset, count; 12 bytes each, sorted by (bank, pc), no two alike:
 *                   u16 bank, u16 pc, u16 maxcyc, u16 entry (the block's index in its region), u32 region
 *    76  u32 x2   relocations: offset, count; 12 bytes each, sorted by place:
 *                   u32 place (in the code), u8 kind, u8 symbol, u16 0, u32 value
 *    84  u32 x3   0
 *
 *   Relocation kinds, for code placed at `base` (P = base + place):
 *     1 CALL   auipc at P, jalr at P+4: a call of runtime function `symbol` (GB_ABI_SYMS order) at S: S - P split
 *              into %hi (auipc) and %lo (jalr)
 *     2 HI20   lui at P: %hi(base + value)
 *     3 LO12   addi or a load at P: %lo(base + value)
 *     4 ABS32  the word at P: base + value
 *   In the file, the bits a relocation writes are zero; everything else in the code is position independent. A
 *   region's code is encoded as if it were alone at a 4-aligned address (compiler/rv32/encode.js), so the code
 *   relocated to `base` is, byte for byte, region k encoded at base + its code offset.
 *
 * Usage: gbi_open, gbi_check_abi, gbi_check_rom; allocate code_len bytes of executable memory at a 4-aligned base,
 * gbi_relocate into it (through a writable alias if need be), sync the caches; allocate nblocks gb_block_ent and
 * nbanks gb_bank_blocks, gbi_blocks; a gb_program over them. */
#ifndef GB_IMAGE_H
#define GB_IMAGE_H

#include <stdint.h>

#include "gb.h"

#ifdef __cplusplus
extern "C" {
#endif

#define GBI_VERSION 1u
#define GBI_HEADER 96u
enum { GBI_CALL = 1, GBI_HI20 = 2, GBI_LO12 = 3, GBI_ABS32 = 4 };

typedef struct {
  const uint8_t *file;
  uint32_t size, version, flags, rom_crc32, nbanks;
  const char *abi, *info;
  uint32_t abi_len, info_len;
  const uint8_t *code, *regions, *blocks, *relocs;
  uint32_t code_len, nregions, nblocks, nrelocs;
} gbi_image;

/* NULL if `file` is a well-formed image of this version (every count, offset, relocation and block checked); else why
 * not, as a static string. im points into file, which must stay. */
const char *gbi_open(gbi_image *im, const uint8_t *file, uint32_t size);

/* the runtime's ABI string (gb_abi.h): "a=0;b=1;...;ent_fn=8;syms=gb_read_slow,gb_write_slow". Writes at most n
 * bytes with the NUL; returns the full length without it. */
uint32_t gbi_abi(char *buf, uint32_t n);

/* NULL if the image's ABI string is `abi`; else a message naming the first entry that differs, in msg[n] (no double
 * quotes: the firmware prints it inside JSON) */
const char *gbi_check_abi(const gbi_image *im, const char *abi, char *msg, uint32_t n);

/* NULL if the image was compiled from this ROM */
const char *gbi_check_rom(const gbi_image *im, uint32_t rom_crc32, uint32_t nbanks);

/* the code, placed at `base` (4-aligned), written to dst (the same memory, or a writable alias of it); syms[k]: the
 * address of the k-th runtime function of GB_ABI_SYMS */
void gbi_relocate(const gbi_image *im, uint8_t *dst, uint32_t base, const uint32_t *syms);

/* the block tables for the code at `base`: ents[nblocks] in the image's order, banks[nbanks] pointing into them */
void gbi_blocks(const gbi_image *im, uintptr_t base, gb_block_ent *ents, gb_bank_blocks *banks);

/* the string at im->info (not NUL-terminated) copied into buf[n] with a NUL */
void gbi_info(const gbi_image *im, char *buf, uint32_t n);

uint32_t gbi_crc32(uint32_t crc, const uint8_t *p, uint32_t n); /* incremental: start with 0 */

#ifdef __cplusplus
}
#endif
#endif

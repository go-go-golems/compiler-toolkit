/* gb_abi.h — what compiled code knows about the runtime: the gb_t offsets and constants it bakes in, and the runtime
 * functions it calls. One list, used three ways:
 *   - the runtime formats it as a string (gbi_abi in gb_image.c); a code image carries the string it was compiled
 *     for, and the loader refuses an image whose string differs from the runtime's;
 *   - tools/gb-layout.mjs asks the RV32 compiler for the values (compiler/gb-layout-rv32.json), which the compiler
 *     uses as `L`;
 *   - the order of the list is the order of the string and of the JSON.
 * Adding, removing or reordering an entry changes the ABI: every image must be built again. */
#ifndef GB_ABI_H
#define GB_ABI_H

#include <stddef.h>

#include "gb.h"

/* X(name, value): name as the compiler's L names it, value an integer constant expression */
#define GB_ABI_FIELDS(X)                                                                                            \
  X(a, offsetof(gb_t, a))                                                                                           \
  X(b, offsetof(gb_t, b))                                                                                           \
  X(c, offsetof(gb_t, c))                                                                                           \
  X(d, offsetof(gb_t, d))                                                                                           \
  X(e, offsetof(gb_t, e))                                                                                           \
  X(h, offsetof(gb_t, h))                                                                                           \
  X(l, offsetof(gb_t, l))                                                                                           \
  X(fz, offsetof(gb_t, fz))                                                                                         \
  X(fn, offsetof(gb_t, fn))                                                                                         \
  X(fh, offsetof(gb_t, fh))                                                                                         \
  X(fc, offsetof(gb_t, fc))                                                                                         \
  X(sp, offsetof(gb_t, sp))                                                                                         \
  X(pc, offsetof(gb_t, pc))                                                                                         \
  X(ime, offsetof(gb_t, ime))                                                                                       \
  X(ei_pending, offsetof(gb_t, ei_pending))                                                                         \
  X(halted, offsetof(gb_t, halted))                                                                                 \
  X(stopped, offsetof(gb_t, stopped))                                                                               \
  X(cyc, offsetof(gb_t, cyc))                                                                                       \
  X(horizon, offsetof(gb_t, horizon))                                                                               \
  X(resync, offsetof(gb_t, resync))                                                                                 \
  X(if_, offsetof(gb_t, if_))                                                                                       \
  X(hram, offsetof(gb_t, hram))                                                                                     \
  X(wram, offsetof(gb_t, wram))                                                                                     \
  X(rom_bank, offsetof(gb_t, rom_bank))                                                                             \
  X(rmap, offsetof(gb_t, rmap))                                                                                     \
  X(wmap, offsetof(gb_t, wmap))                                                                                     \
  X(region_blocks, offsetof(gb_t, stats.region_blocks))                                                             \
  X(lcache, offsetof(gb_t, lcache))                                                                                 \
  X(rom0_bank, offsetof(gb_t, rom0_bank))                                                                           \
  X(ptr, sizeof(void *))                                                                                            \
  X(resync_all, GB_RESYNC_ALL)                                                                                      \
  X(lcache_n, GB_LOOKUP_CACHE)                                                                                      \
  X(lcache_size, sizeof(((gb_t *)0)->lcache[0]))                                                                    \
  X(lcache_e, offsetof(gb_t, lcache[0].e) - offsetof(gb_t, lcache[0].key))                                          \
  X(ent_maxcyc, offsetof(gb_block_ent, maxcyc))                                                                     \
  X(ent_entry, offsetof(gb_block_ent, entry))                                                                       \
  X(ent_fn, offsetof(gb_block_ent, fn))

/* the runtime functions compiled code calls, in the order an image's relocations number them */
#define GB_ABI_SYMS(X) X(gb_read_slow) X(gb_write_slow)

#endif

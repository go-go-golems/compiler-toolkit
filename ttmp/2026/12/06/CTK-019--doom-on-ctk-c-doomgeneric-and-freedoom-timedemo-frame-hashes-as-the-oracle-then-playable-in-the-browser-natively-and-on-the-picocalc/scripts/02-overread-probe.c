/* 02-overread-probe.c — CTK-019's investigation probe (never part of a build under test): which frames of a timedemo
 * draw wall or sky pixels from bytes past the end of the texture data they come from.
 *
 * Doom's R_DrawColumn reads dc_source[(frac >> FRACBITS) & 127]: up to 127 bytes from the column's start, whatever the
 * texture's height. When the column comes from R_GetColumn (a patch lump's column, or a composite texture's), the
 * bytes past the end of that lump or composite block are not Doom's data: zone block headers (pointers among them),
 * padding, the next block. A frame drawn from them depends on the memory layout (LP64 or ILP32, the allocator, ASLR),
 * not on the program's defined computations.
 *
 * Sprites and masked textures too: R_DrawVisSprite caches the sprite's patch lump (W_CacheLumpNum, wrapped here as
 * well) and draws its posts with R_DrawMaskedColumn, which calls R_DrawColumn with dc_source at a post's data and
 * dc_texturemid from the post's top; where frac starts a little above the post, (frac >> FRACBITS) & 127 is 127,
 * 127 bytes past the post's start. Every R_DrawColumn whose dc_source lies in the block last returned by R_GetColumn
 * or W_CacheLumpNum is checked against that block's end.
 *
 * The second kind of undefined memory: a composite texture (R_GenerateComposite) is a Z_Malloc'd block that the
 * texture's patches are drawn into; where no patch covers a column's rows, the bytes stay what the zone held before.
 * With CTK_FILL=N in the environment, every block Z_Malloc returns is filled with the byte N first: frames whose
 * hashes differ between two fills are drawn from such bytes.
 *
 * The third kind: an index out of an array's bounds (R_RenderSegLoop's finetangent[angle] with angle 4096, one past
 * finetangent[4096], r_segs.c:257, which reads whatever the compiler placed after the table). The probe is built with
 * gcc's -fsanitize=bounds, and this file defines UBSan's handler, so that every occurrence is printed (libubsan's own
 * handler reports each source location once): `ubsan-bounds FILE:LINE:COL index N`.
 *
 * Built by 02-overread-probe.sh with the reference's sources, r_data.c compiled with -DR_GetColumn=R_GetColumn_doom,
 * r_draw.c with -DR_DrawColumn=R_DrawColumn_doom and z_zone.c with -DZ_Malloc=Z_Malloc_doom: the callers then call
 * these wrappers, which call Doom's functions unchanged. Prints `overread` (with the column) before the frame's `frame`
 * line.
 */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "doomtype.h"
#include "r_defs.h"
#include "r_state.h"
#include "m_fixed.h"
#include "r_local.h"
#include "r_main.h"
#include "w_wad.h"
#include "z_zone.h"

extern int *texturewidthmask;
extern int *texturecompositesize;
extern short **texturecolumnlump;
extern unsigned short **texturecolumnofs;
extern byte **texturecomposite;

byte *R_GetColumn_doom(int tex, int col);
void *W_CacheLumpNum_doom(int lump, int tag);
void *Z_Malloc_doom(int size, int tag, void *user);

void *Z_Malloc(int size, int tag, void *user) {
  static int fill = -2;
  if (fill == -2) fill = getenv("CTK_FILL") ? atoi(getenv("CTK_FILL")) : -1;
  void *p = Z_Malloc_doom(size, tag, user);
  if (fill >= 0) memset(p, fill, (size_t)size);
  return p;
}
void R_DrawColumn_doom(void);

/* UBSan's handler for an index out of bounds (gcc's libubsan ABI: the source location first in its data) */
struct ubsan_loc {
  const char *file;
  unsigned line, col;
};
void __ubsan_handle_out_of_bounds(struct ubsan_loc *loc, unsigned long index) {
  const char *f = strrchr(loc->file, '/');
  printf("ubsan-bounds %s:%u:%u index %ld\n", f ? f + 1 : loc->file, loc->line, loc->col, (long)index);
}

static byte *last_ret, *last_base;
static int last_size, last_tex, last_lump;

void *W_CacheLumpNum(int lump, int tag) {
  byte *p = W_CacheLumpNum_doom(lump, tag);
  last_ret = 0;
  last_base = p;
  last_size = W_LumpLength(lump);
  last_tex = -1;
  last_lump = lump;
  return p;
}

byte *R_GetColumn(int tex, int col) {
  byte *r = R_GetColumn_doom(tex, col);
  int c = col & texturewidthmask[tex];
  int lump = texturecolumnlump[tex][c];
  last_ret = r;
  last_tex = tex;
  last_lump = lump;
  if (lump > 0) {
    last_base = (byte *)W_CacheLumpNum_doom(lump, PU_CACHE);
    last_size = W_LumpLength(lump);
  } else {
    last_base = texturecomposite[tex];
    last_size = texturecompositesize[tex];
  }
  return r;
}

void R_DrawColumn(void) {
  if (last_base && dc_source >= last_base && dc_source < last_base + last_size && dc_yh >= dc_yl) {
    fixed_t frac = dc_texturemid + (dc_yl - centery) * dc_iscale;
    int max = 0;
    for (int i = 0; i <= dc_yh - dc_yl; i++, frac += dc_iscale) {
      int idx = (frac >> FRACBITS) & 127;
      if (idx > max) max = idx;
    }
    long end = (long)(dc_source - last_base) + max; /* the last byte read, from the block's start */
    if (end >= last_size)
      printf("overread x %d %s %d lump %d block %d read-to %ld (%ld past)\n", dc_x, last_ret ? "tex" : "patch",
             last_tex, last_lump, last_size, end, end - last_size + 1);
  }
  R_DrawColumn_doom();
}

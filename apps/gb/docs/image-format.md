# Code images

A code image (`.gbimg`) is one game's compiled regions, made on the host (`node tools/gbrv.mjs image GAME`) and loaded
by the firmware from the SD card. The normative description of the format is the comment at the top of
`runtime/gb_image.h`; this page explains it.

## Where images live

`<card>/gbrv/<rom crc32, 8 hex digits>/images/<name>.gbimg`. When a game loads, the firmware takes the image named
after the game (`sml.gbimg` for `sml`), or the only image in the directory; `image use NAME` loads another one,
`image use none` runs the interpreter alone. `node tools/gbrv.mjs image GAME --sd MOUNT` writes there, and
`tools/gbrv.py put FILE <crc>/images/NAME.gbimg` uploads over USB.

## Layout

All integers little-endian.

| part | contents |
|---|---|
| header (96 bytes) | magic `GBRVIMG\0`, version 1, header and file size, CRC-32 of everything after byte 24, flags (bit 0: RVC), the ROM's CRC-32 and bank count, offsets and counts of the parts below |
| ABI string | what the code bakes in: `a=0;b=1;…;ent_fn=8;syms=gb_read_slow,gb_write_slow` |
| info string | for people: game, region count, RVC, compiler version (with a hash of `compiler/`) and toolkit version |
| code | the regions, one after another at 4-aligned offsets |
| regions (16 B each) | code offset, code length, function offset, block count |
| blocks (12 B each) | bank, pc, maxcyc, entry (the block's index in its region), region; sorted by bank and pc, no repeats |
| relocations (12 B each) | place, kind, symbol, value; sorted by place, not overlapping |

## Relocations

Each region is encoded alone at a nominal base far from the runtime (`0x4a000000`, with the runtime's functions
160 MB away), so no call of the runtime is shortened to a near jump and nothing about the layout depends on the
address. The encoder lists the places whose bits do depend on it; in the file those bits are zero. For code placed
at `base`, with P = base + place:

| kind | at P | filled in |
|---|---|---|
| 1 CALL | `auipc` + `jalr` | a call of runtime function `symbol` at S: `%hi(S - P)`, `%lo(S - P)` |
| 2 HI20 | `lui` | `%hi(base + value)` |
| 3 LO12 | `addi` or a load | `%lo(base + value)` |
| 4 ABS32 | a word | `base + value` |

Jump tables (a region's entry switch, switches inside it) produce HI20/LO12 pairs and ABS32 words; 74-83% of all
relocations are table words, and they make an image 37-46% larger than its code. Branches, jumps and calls inside the code are PC-relative and need nothing.

The relocated code is, byte for byte, each region encoded directly at base + its offset. `npm run image-check`
checks exactly that for every region of the three games, at three bases, with the C loader.

## What the loader refuses

`gbi_open` (`runtime/gb_image.c`) checks the header, the CRC, every part's bounds, the regions' order and alignment,
every block (inside the ROM, in a region, sorted) and every relocation (kind, bounds, alignment, the instruction it
sits on, zero bits, no overlap). Then the firmware checks the ABI string against its own (`gbi_abi`; the message names
the first differing field) and the ROM's CRC and size. Any refusal leaves the game on the interpreter and is printed
as `#IMAGE {"ev":"none","why":"…"}`.

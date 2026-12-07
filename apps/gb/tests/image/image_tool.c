/* image_tool.c — the firmware's image loader (runtime/gb_image.c) on the host, for tests/image/.
 *
 *   image_tool abi                                      print this build's ABI string (the host's gb_t layout)
 *   image_tool check FILE [--abi ABIFILE] [--rom CRC NBANKS]
 *                                                       open the image and check it; print "ok" or the refusal, exit 1
 *   image_tool place FILE BASE SYM0 SYM1 CODE BLOCKS    relocate the code to BASE with the runtime functions at SYM0,
 *                                                       SYM1 (hex); write the code to CODE and the block tables to
 *                                                       BLOCKS, one line per block: bank pc maxcyc entry fn (hex)
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "gb_image.h"

static uint8_t *slurp(const char *path, uint32_t *n) {
  FILE *f = fopen(path, "rb");
  if (!f) { perror(path); exit(2); }
  fseek(f, 0, SEEK_END);
  long len = ftell(f);
  fseek(f, 0, SEEK_SET);
  uint8_t *p = malloc(len ? (size_t)len : 1);
  if (fread(p, 1, (size_t)len, f) != (size_t)len) { perror(path); exit(2); }
  fclose(f);
  *n = (uint32_t)len;
  return p;
}

int main(int argc, char **argv) {
  if (argc >= 2 && !strcmp(argv[1], "abi")) {
    char buf[2048];
    gbi_abi(buf, sizeof buf);
    puts(buf);
    return 0;
  }
  if (argc < 3) { fprintf(stderr, "usage: see image_tool.c\n"); return 2; }
  uint32_t n;
  uint8_t *file = slurp(argv[2], &n);
  gbi_image im;
  const char *err = gbi_open(&im, file, n);
  if (!strcmp(argv[1], "check")) {
    char msg[512];
    for (int i = 3; !err && i < argc; i++) {
      if (!strcmp(argv[i], "--abi") && i + 1 < argc) {
        uint32_t an;
        char *abi = (char *)slurp(argv[++i], &an);
        abi = realloc(abi, an + 1);
        abi[an] = 0;
        while (an && (abi[an - 1] == '\n' || abi[an - 1] == '\r')) abi[--an] = 0;
        err = gbi_check_abi(&im, abi, msg, sizeof msg);
      } else if (!strcmp(argv[i], "--rom") && i + 2 < argc) {
        err = gbi_check_rom(&im, (uint32_t)strtoul(argv[i + 1], NULL, 16), (uint32_t)strtoul(argv[i + 2], NULL, 0));
        i += 2;
      }
    }
    puts(err ? err : "ok");
    return err ? 1 : 0;
  }
  if (!strcmp(argv[1], "place") && argc == 8) {
    if (err) { puts(err); return 1; }
    uint32_t base = (uint32_t)strtoul(argv[3], NULL, 16);
    uint32_t syms[2] = {(uint32_t)strtoul(argv[4], NULL, 16), (uint32_t)strtoul(argv[5], NULL, 16)};
    uint8_t *code = malloc(im.code_len ? im.code_len : 1);
    gbi_relocate(&im, code, base, syms);
    FILE *f = fopen(argv[6], "wb");
    if (!f || fwrite(code, 1, im.code_len, f) != im.code_len) { perror(argv[6]); return 2; }
    fclose(f);
    gb_block_ent *ents = malloc(sizeof *ents * (im.nblocks ? im.nblocks : 1));
    gb_bank_blocks *banks = malloc(sizeof *banks * im.nbanks);
    gbi_blocks(&im, base, ents, banks);
    f = fopen(argv[7], "w");
    if (!f) { perror(argv[7]); return 2; }
    for (uint32_t b = 0; b < im.nbanks; b++)
      for (uint32_t i = 0; i < banks[b].n; i++) {
        const gb_block_ent *e = &banks[b].ents[i];
        fprintf(f, "%u %u %u %u %lx\n", b, e->pc, e->maxcyc, e->entry, (unsigned long)(uintptr_t)e->fn);
      }
    fclose(f);
    return 0;
  }
  fprintf(stderr, "usage: see image_tool.c\n");
  return 2;
}

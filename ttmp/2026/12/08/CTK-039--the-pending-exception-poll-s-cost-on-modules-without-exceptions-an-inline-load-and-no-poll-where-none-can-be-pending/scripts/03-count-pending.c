// 03-count-pending.c — an LD_PRELOAD interposer that counts the calls compiled code makes to ctkw_exn_pending (the
// pending-exception poll) and prints the count at exit. It returns NULL: correct only for programs that never throw
// (the benchmarks' modules have no tags and no throw), which is what it is for.
//   cc -shared -fPIC -O2 -o count-pending.so 03-count-pending.c
//   COUNT_PENDING_OUT=FILE LD_PRELOAD=$PWD/count-pending.so node … bench.ts check --workloads … --builds ours
// Each process that polled appends a line to FILE (the runner captures the programs' stderr).
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>
static unsigned long long polls;
void *ctkw_exn_pending(uint8_t *ctx) { (void)ctx; polls++; return 0; }
__attribute__((destructor)) static void report(void) {
  if (!polls) return;
  const char *out = getenv("COUNT_PENDING_OUT");
  FILE *f = out ? fopen(out, "a") : stderr;
  if (!f) return;
  char cmd[4096] = {0};
  FILE *c = fopen("/proc/self/cmdline", "r");
  size_t n = c ? fread(cmd, 1, sizeof cmd - 1, c) : 0;
  if (c) fclose(c);
  for (size_t i = 0; i < n; i++) if (!cmd[i]) cmd[i] = ' ';
  fprintf(f, "%llu polls: %s\n", polls, cmd);
  if (f != stderr) fclose(f);
}

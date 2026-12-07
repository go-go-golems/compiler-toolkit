/* hello.c — the smallest hosted program: printf from wasi-libc, linked as a static archive is. */
#include <stdio.h>

int main(int argc, char **argv) {
  printf("hello from ctk-c, %d argument%s\n", argc - 1, argc == 2 ? "" : "s");
  for (int i = 1; i < argc; i++) printf("  %s\n", argv[i]);
  return 0;
}

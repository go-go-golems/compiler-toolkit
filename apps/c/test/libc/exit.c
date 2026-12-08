/* argv, atexit (in reverse order, run by exit and by returning from main), output flushed at exit, and exit's
   status as the process's exit code. Run with the arguments in exit.args. */
#include <stdio.h>
#include <stdlib.h>

static void a1(void) { printf("atexit 1\n"); }
static void a2(void) { printf("atexit 2\n"); }
static void a3(void) { fprintf(stderr, "atexit 3 to stderr\n"); }

int main(int argc, char **argv) {
  printf("argc %d\n", argc);
  for (int i = 1; i < argc; i++) printf("argv[%d] = [%s]\n", i, argv[i]);
  printf("argv[argc] %s\n", argv[argc] ? "non-null" : "NULL");
  atexit(a1);
  atexit(a2);
  atexit(a3);
  printf("no newline at the end, flushed by exit");
  exit(argc + 40);
}

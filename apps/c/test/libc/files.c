/* files: write a file and read it back, append, "r+" overwriting in place, fseek/ftell/rewind, ungetc, fgets, a
   missing file, "wx" on an existing one, remove, rename, tmpfile. On ctk-c the files live in memory; glibc's
   expectations were made in a scratch directory. */
#include <errno.h>
#include <stdio.h>
#include <string.h>

static void dump(const char *name) {
  FILE *f = fopen(name, "r");
  if (!f) {
    printf("%s: cannot open (%s)\n", name, errno == ENOENT ? "ENOENT" : "other");
    return;
  }
  int c, n = 0;
  printf("%s: [", name);
  while ((c = fgetc(f)) != EOF) {
    putchar(c == '\n' ? '|' : c);
    n++;
  }
  printf("] %d bytes, eof %d\n", n, feof(f) != 0);
  fclose(f);
}

int main(void) {
  FILE *f = fopen("ctk-test-a.txt", "w");
  printf("fwrite %zu\n", fwrite("hello\nworld\n", 1, 12, f));
  fprintf(f, "%d %s\n", 42, "formatted");
  fclose(f);
  dump("ctk-test-a.txt");
  f = fopen("ctk-test-a.txt", "a");
  fputs("appended\n", f);
  fclose(f);
  dump("ctk-test-a.txt");
  f = fopen("ctk-test-a.txt", "r+");
  fseek(f, 6, SEEK_SET);
  fputs("WORLD", f);
  printf("ftell %ld\n", ftell(f));
  fseek(f, -9, SEEK_END);
  char buf[32];
  printf("fgets [%s]", fgets(buf, sizeof buf, f));
  rewind(f);
  int c = fgetc(f);
  ungetc(c, f);
  c = fgetc(f); /* (one call per statement: the order in which arguments are evaluated is unspecified) */
  printf("ungetc %c ftell %ld\n", c, ftell(f));
  fclose(f);
  dump("ctk-test-a.txt");
  dump("ctk-test-missing.txt");
  errno = 0;
  f = fopen("ctk-test-a.txt", "wx");
  printf("wx on an existing file: %s, EEXIST %d\n", f ? "opened" : "NULL", errno == EEXIST);
  printf("rename %d\n", rename("ctk-test-a.txt", "ctk-test-b.txt"));
  dump("ctk-test-a.txt");
  dump("ctk-test-b.txt");
  int r1 = remove("ctk-test-b.txt");
  printf("remove %d %d\n", r1, remove("ctk-test-b.txt"));
  dump("ctk-test-b.txt");
  FILE *t = tmpfile();
  fputs("temporary", t);
  rewind(t);
  printf("tmpfile [%s]\n", fgets(buf, sizeof buf, t));
  fclose(t);
  f = fopen("ctk-test-c.txt", "w+");
  for (int i = 0; i < 1000; i++) fprintf(f, "%d,", i);
  printf("ftell %ld\n", ftell(f));
  fseek(f, 0, SEEK_SET);
  long sum = 0;
  int v;
  char comma;
  while (fscanf(f, "%d%c", &v, &comma) == 2) sum += v;
  printf("sum %ld\n", sum);
  fclose(f);
  remove("ctk-test-c.txt");

  /* stdout reopened on a file and closed (gcc torture printf-2: fclose freed the static stdout object); the rest of
     the output goes to stderr */
  fflush(stdout);
  if (!freopen("ctk-test-d.txt", "w", stdout)) return 1;
  printf("1%c%s%i", '2', "34", 5);
  fclose(stdout);
  f = fopen("ctk-test-d.txt", "r");
  char word[16] = "";
  int got = fscanf(f, "%15s", word);
  fclose(f);
  remove("ctk-test-d.txt");
  fprintf(stderr, "reopened stdout: %d %s\n", got, word);
  return 0;
}

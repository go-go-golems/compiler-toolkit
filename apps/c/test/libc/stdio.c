/* stdio.h against glibc: character and line input from stdin (stdio.stdin), ungetc, end of file, output to stdout
   and stderr, fputs/puts/putchar/fwrite, the return values, fflush, and FILE operations WASI has no files for */
#include <stdio.h>
#include <string.h>
#include <errno.h>

int main(void) {
  char line[16];
  int c = getchar();
  printf("first %c\n", c);
  ungetc('Z', stdin);
  printf("unget %c\n", getchar());
  while (fgets(line, sizeof line, stdin)) {
    size_t n = strlen(line);
    printf("line %zu [%s]%s", n, line, line[n - 1] == '\n' ? "" : "\n");
    if (!strncmp(line, "stop", 4)) break;
  }
  int words = 0, chars = 0, in = 0;
  while ((c = getc(stdin)) != EOF) {
    chars++;
    if (c == ' ' || c == '\n') in = 0;
    else if (!in) in = 1, words++;
  }
  printf("rest: %d words, %d chars, eof %d err %d\n", words, chars, feof(stdin) != 0, ferror(stdin) != 0);
  printf("again %d\n", getchar() == EOF);
  clearerr(stdin);
  printf("cleared %d\n", feof(stdin) != 0);
  int r = puts("puts line");
  printf("puts >= 0: %d\n", r >= 0);
  printf("fputs %d\n", fputs("fputs text\n", stdout) >= 0);
  printf("putchar %d\n", putchar('P'));
  printf("fwrite %zu\n", fwrite("abcdef", 2, 3, stdout));
  putchar('\n');
  fprintf(stderr, "to stderr %d\n", 7);
  fputs("more stderr\n", stderr);
  fputc('!', stderr);
  fputc('\n', stderr);
  printf("printf returns %d\n", printf("%s", ""));
  printf("fprintf returns %d\n", fprintf(stdout, "x%dy\n", 12));
  fflush(stdout);
  errno = 0;
  FILE *f = fopen("/surely/not/here.txt", "r");
  printf("fopen %s errno set %d\n", f ? "opened" : "NULL", errno != 0);
  printf("fileno %d %d %d\n", fileno(stdin), fileno(stdout), fileno(stderr));
  printf("EOF %d BUFSIZ>0 %d\n", EOF, BUFSIZ > 0);
  return 0;
}

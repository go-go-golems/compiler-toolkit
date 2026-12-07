/* string.h, strings.h and ctype.h against glibc (strdup, strndup, strnlen, strtok_r, strcasecmp and ffs are POSIX) */
#define _POSIX_C_SOURCE 200809L
#define _XOPEN_SOURCE 700 /* ffs: XSI in musl's strings.h (POSIX 2008 base in glibc's) */
#include <stdio.h>
#include <string.h>
#include <strings.h>
#include <ctype.h>
#include <stdlib.h>

static int sgn(int x) { return x < 0 ? -1 : x > 0; }

int main(void) {
  char a[64], b[64];
  strcpy(a, "hello");
  strcat(a, ", world");
  printf("%s %zu\n", a, strlen(a));
  strncpy(b, "abc", 6);
  printf("%d %d %d %d\n", b[0], b[3], b[4], b[5]);
  strncpy(b, "abcdefgh", 4);
  b[4] = 0;
  printf("%s\n", b);
  strncat(b, "XYZW", 2);
  printf("%s\n", b);
  printf("%d %d %d %d\n", sgn(strcmp("abc", "abd")), sgn(strcmp("abc", "abc")), sgn(strcmp("b", "abc")), sgn(strcmp("", "a")));
  printf("%d %d %d\n", sgn(strncmp("abcx", "abcy", 3)), sgn(strncmp("abcx", "abcy", 4)), sgn(strcmp("\xff", "a")));
  printf("%d %d\n", sgn(memcmp("ab\0c", "ab\0d", 4)), sgn(memcmp("\x80", "\x01", 1)));
  const char *s = "the quick brown fox";
  printf("%s|%s|%s|%s\n", strchr(s, 'q'), strrchr(s, 'o'), strstr(s, "brown"), strpbrk(s, "xyz"));
  printf("%d %d %d\n", strchr(s, 'z') == NULL, strchr(s, 0) == s + strlen(s), strstr(s, "") == s);
  printf("%zu %zu %zu\n", strspn(s, "eht "), strcspn(s, "qb"), strcspn(s, ""));
  printf("%s\n", (char *)memchr(s, 'k', strlen(s)));
  memset(a, 'x', 10);
  a[10] = 0;
  printf("%s\n", a);
  strcpy(a, "0123456789");
  memmove(a + 2, a, 6);
  printf("%s\n", a);
  strcpy(a, "0123456789");
  memmove(a, a + 3, 6);
  printf("%s\n", a);
  char t[] = "a,b,,c;d";
  for (char *p = strtok(t, ",;"); p; p = strtok(NULL, ",;")) printf("[%s]", p);
  printf("\n");
  char u[] = "x=1&y=2", *save, *tok;
  for (tok = strtok_r(u, "&", &save); tok; tok = strtok_r(NULL, "&", &save)) printf("{%s}", tok);
  printf("\n");
  char *d = strdup("dup");
  char *n = strndup("truncate", 5);
  printf("%s %s %zu\n", d, n, strnlen("abcdef", 3));
  free(d);
  free(n);
  printf("%d %d %d\n", sgn(strcasecmp("HeLLo", "hello")), sgn(strcasecmp("a", "B")), sgn(strncasecmp("abcD", "ABCe", 3)));
  printf("%d %d %d %d\n", ffs(0), ffs(1), ffs(0x80), ffs(-2147483647 - 1));
  printf("%s\n", strerror(0) != NULL ? "strerror ok" : "strerror null");
  for (int c = 0; c < 128; c++) {
    int m = (isalnum(c) ? 1 : 0) | (isalpha(c) ? 2 : 0) | (iscntrl(c) ? 4 : 0) | (isdigit(c) ? 8 : 0) |
            (isgraph(c) ? 16 : 0) | (islower(c) ? 32 : 0) | (isprint(c) ? 64 : 0) | (ispunct(c) ? 128 : 0) |
            (isspace(c) ? 256 : 0) | (isupper(c) ? 512 : 0) | (isxdigit(c) ? 1024 : 0) | (isblank(c) ? 2048 : 0);
    printf("%x%c", m, c % 16 == 15 ? '\n' : ' ');
  }
  for (int c = 0; c < 128; c++) printf("%c", isprint(toupper(c)) ? toupper(c) : '.');
  printf("\n");
  for (int c = 0; c < 128; c++) printf("%c", isprint(tolower(c)) ? tolower(c) : '.');
  printf("\n%d %d\n", toupper(EOF), isalpha(EOF));
  return 0;
}

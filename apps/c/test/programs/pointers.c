#include "io.h"
#include <stddef.h>

static void swap(int *a, int *b) { int t = *a; *a = *b; *b = t; }

static void bubble(int *a, int n) {
  for (int i = 0; i < n; i++)
    for (int j = 0; j + 1 < n - i; j++)
      if (a[j] > a[j + 1]) swap(&a[j], &a[j + 1]);
}

static int sum2d(int m[][4], int rows) {
  int s = 0;
  for (int i = 0; i < rows; i++)
    for (int j = 0; j < 4; j++) s += m[i][j] * (i + 1);
  return s;
}

static size_t my_strlen(const char *s) { const char *p = s; while (*p) p++; return p - s; }

static char *my_strcpy(char *d, const char *s) { char *r = d; while ((*d++ = *s++)); return r; }

int g[10];
int *gp = &g[3];
const char *msg = "global string";
char buf[32];

int main(void) {
  int a[8] = {9, 4, 7, 1, 8, 2, 6, 3};
  bubble(a, 8);
  for (int i = 0; i < 8; i++) print_int(a[i]);
  NL();
  int m[3][4] = {{1, 2, 3, 4}, {5, 6, 7, 8}, {9, 10, 11, 12}};
  SHOW("sum2d", sum2d(m, 3));
  SHOW("strlen", (int)my_strlen("hello world"));
  print_str(my_strcpy(buf, msg)); NL();
  *gp = 42;
  SHOW("g[3]", g[3]);
  gp[2] = 7;
  SHOW("g[5]", g[5]);
  int *p = a, *q = a + 5;
  SHOW("q-p", (int)(q - p));
  SHOW("*q", *q);
  SHOW("p[q-p]", p[q - p]);
  SHOW("q>p", q > p);
  p += 2;
  SHOW("*p", *p);
  SHOW("*--q", *--q);
  int x = 5;
  int *px = &x;
  int **ppx = &px;
  **ppx = 11;
  SHOW("x", x);
  char *c = (char *)&x;
  SHOW("c[0]", c[0]);
  void *v = a;
  int *iv = v;
  SHOW("iv[7]", iv[7]);
  SHOW("null", px != NULL && !(px == 0));
  long diff = &m[2][1] - &m[0][0];
  SHOW("diff", (int)diff);
  SHOW("sizeof m", (int)sizeof m);
  SHOW("sizeof m[0]", (int)sizeof m[0]);
  SHOW("idx", 2[a]);
  return 0;
}

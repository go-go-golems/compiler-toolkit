#include "io.h"

#define N 8
static int cols[N], solutions;

static int safe(int row, int col) {
  for (int r = 0; r < row; r++) {
    int c = cols[r];
    if (c == col || c - col == r - row || c - col == row - r) return 0;
  }
  return 1;
}
static void queens(int row) {
  if (row == N) { solutions++; return; }
  for (int c = 0; c < N; c++)
    if (safe(row, c)) { cols[row] = c; queens(row + 1); }
}

static void qsort_int(int *a, int lo, int hi) {
  if (lo >= hi) return;
  int p = a[(lo + hi) / 2], i = lo, j = hi;
  while (i <= j) {
    while (a[i] < p) i++;
    while (a[j] > p) j--;
    if (i <= j) { int t = a[i]; a[i] = a[j]; a[j] = t; i++; j--; }
  }
  qsort_int(a, lo, j);
  qsort_int(a, i, hi);
}

static int bsearch_int(const int *a, int n, int key) {
  int lo = 0, hi = n - 1;
  while (lo <= hi) {
    int mid = lo + ((hi - lo) >> 1);
    if (a[mid] == key) return mid;
    if (a[mid] < key) lo = mid + 1; else hi = mid - 1;
  }
  return -1;
}

struct cell { int value; struct cell *next; };
static struct cell pool[64];
static int used;
static struct cell *cons(int v, struct cell *next) { struct cell *c = &pool[used++]; c->value = v; c->next = next; return c; }
static struct cell *reverse(struct cell *l) { struct cell *r = 0; while (l) { struct cell *n = l->next; l->next = r; r = l; l = n; } return r; }

static unsigned hash(const char *s) { unsigned h = 5381; while (*s) h = h * 33 ^ (unsigned char)*s++; return h; }

static void itoa10(int v, char *out) {
  char tmp[12]; int k = 0; unsigned u = v < 0 ? -(unsigned)v : (unsigned)v;
  do { tmp[k++] = '0' + u % 10; u /= 10; } while (u);
  if (v < 0) *out++ = '-';
  while (k) *out++ = tmp[--k];
  *out = 0;
}

static unsigned long long fact(int n) { return n <= 1 ? 1 : n * fact(n - 1); }

static int gcd(int a, int b) { while (b) { int t = a % b; a = b; b = t; } return a; }

int main(void) {
  queens(0);
  SHOW("queens", solutions);
  int a[20];
  unsigned seed = 12345;
  for (int i = 0; i < 20; i++) { seed = seed * 1103515245 + 12345; a[i] = (seed >> 16) % 1000; }
  qsort_int(a, 0, 19);
  for (int i = 0; i < 20; i++) { print_int(a[i]); putchar(i < 19 ? ',' : '\n'); }
  SHOW("bsearch", bsearch_int(a, 20, a[13]));
  struct cell *l = 0;
  for (int i = 1; i <= 5; i++) l = cons(i * i, l);
  l = reverse(l);
  for (struct cell *p = l; p; p = p->next) { print_int(p->value); putchar(' '); }
  NL();
  print_uint(hash("the quick brown fox")); NL();
  char buf[16];
  itoa10(-2147483647 - 1, buf); print_str(buf); NL();
  itoa10(90210, buf); print_str(buf); NL();
  print_u64(fact(20)); NL();
  SHOW("gcd", gcd(1071, 462));
  int tri[6][6] = {0};
  for (int i = 0; i < 6; i++) { tri[i][0] = 1; for (int j = 1; j <= i; j++) tri[i][j] = tri[i-1][j-1] + tri[i-1][j]; }
  for (int j = 0; j < 6; j++) print_int(tri[5][j]);
  NL();
  return solutions % 256;
}

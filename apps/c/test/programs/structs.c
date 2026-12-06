#include "io.h"
#include <stddef.h>

struct point { int x, y; };
struct rect { struct point a, b; char tag; };
typedef struct node { int v; struct node *next; } node;
union pun { float f; unsigned u; unsigned char b[4]; };
struct bits { unsigned a : 3; signed b : 5; unsigned c : 12; int : 0; unsigned d : 1; };
struct big { long long q; char c; double d; short s; };

static struct point add(struct point p, struct point q) { struct point r = { p.x + q.x, p.y + q.y }; return r; }
static int area(const struct rect *r) { return (r->b.x - r->a.x) * (r->b.y - r->a.y); }
static struct rect mk(int w, int h) { struct rect r = { {0, 0}, {w, h}, 'r' }; return r; }

static int len(node *n) { int k = 0; for (; n; n = n->next) k++; return k; }

struct point gpt = { .y = 5, .x = 3 };
struct rect grs[2] = { [1] = { .b = { 10, 20 } }, [0] = { {1, 1}, {4, 5}, 'q' } };
node n3 = { 3, 0 }, n2 = { 2, &n3 }, n1 = { 1, &n2 };

/* a bit-field narrower than int promotes to int, also as the left operand of a compound assignment and as the value
   of an assignment (PR #5 review: `s.x /= -2` divided unsigned) */
struct bfops { unsigned x : 3; unsigned long long v : 3; long long w : 5; unsigned y : 31; unsigned z : 32; };
static void bitfield_ops(void) {
  struct bfops s = { 6, 6, -4, 6, 6 };
  s.x /= -2;
  SHOW("x /= -2", s.x);
  s.x = 6;
  s.x %= -4;
  SHOW("x %= -4", s.x);
  s.v /= -2;
  SHOW("v /= -2", (int)s.v);
  s.w /= 3u;
  SHOW("w /= 3u", (int)s.w);
  s.y /= -2;
  print_uint(s.y); NL();
  s.z /= -2;
  print_uint(s.z); NL();
  s.x = 6;
  s.x >>= 1;
  SHOW("x >>= 1", s.x);
  s.x = 5;
  SHOW("(x /= -1) / -1", (s.x /= -1) / -1);
  SHOW("x", s.x);
  SHOW("(x = 5) / -1", (s.x = 5) / -1);
  s.x = 3;
  SHOW("(++x) / -1", (++s.x) / -1);
  s.x = 7;
  s.x += 1;
  s.x *= -1;
  s.x -= 2;
  SHOW("x", s.x);
}

int main(void) {
  struct point p = { 1, 2 }, q = { 10, 20 };
  struct point r = add(p, q);
  SHOW("r.x", r.x); SHOW("r.y", r.y);
  SHOW("gpt", gpt.x * 10 + gpt.y);
  SHOW("area0", area(&grs[0]));
  SHOW("area1", area(&grs[1]));
  SHOW("tag", grs[0].tag);
  struct rect rr = mk(6, 7);
  SHOW("area mk", area(&rr));
  SHOW("mk().b.y", mk(3, 9).b.y);
  SHOW("len", len(&n1));
  struct rect copy = grs[0];
  copy.a.x = 0;
  SHOW("copy", area(&copy) * 100 + grs[0].a.x);
  union pun u; u.f = 1.0f;
  print_uint(u.u); NL();
  SHOW("b[3]", u.b[3]);
  struct bits bt = { 5, -3, 4000, 1 };
  SHOW("a", bt.a); SHOW("b", bt.b); SHOW("c", bt.c); SHOW("d", bt.d);
  bt.b += 20;
  SHOW("b+20", bt.b);
  bt.a = 9;
  SHOW("a=9", bt.a);
  SHOW("sizeof bits", (int)sizeof(struct bits));
  SHOW("sizeof big", (int)sizeof(struct big));
  SHOW("offsetof d", (int)offsetof(struct big, d));
  SHOW("offsetof s", (int)offsetof(struct big, s));
  struct point arr[3] = { [2] = {7, 8} };
  arr[0] = arr[2];
  SHOW("arr0", arr[0].x + arr[0].y + arr[1].x);
  struct point *pp = &arr[2];
  pp->x++;
  SHOW("pp->x", pp->x);
  struct { int a; struct { int b, c; }; } anon = { 1, { 2, 3 } };
  SHOW("anon", anon.a + anon.b * 10 + anon.c * 100);
  struct point cl = (struct point){ 4, 5 };
  SHOW("compound", cl.x * cl.y);
  int *ip = (int[]){ 10, 20, 30 };
  SHOW("ip[2]", ip[2]);
  bitfield_ops();
  return 0;
}

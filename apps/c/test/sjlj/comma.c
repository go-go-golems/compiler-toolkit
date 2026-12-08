/* setjmp as the right operand of a comma, `(push(&h), setjmp(h.jb)) == 0`: MicroPython's setjmp-based nlr_push
   (py/nlr.h). The comma's left operand runs once, before the setjmp; a longjmp lands after it, so it does not run
   again: the handler stack below stays balanced through nested handlers, a raise from two frames down, a re-raise,
   and a loop of 1000 raises. (CTK-024) */
#include <setjmp.h>
#include <stdio.h>

typedef struct handler {
  struct handler *prev;
  jmp_buf jb;
  int value;
} handler;

static handler *top;
static int pushes;

static void push(handler *h) {
  h->prev = top;
  top = h;
  pushes++;
}
static void pop(void) { top = top->prev; }
static void raise_(int v) {
  handler *h = top;
  top = h->prev; /* as nlr_jump: the handler is popped before the jump */
  h->value = v;
  longjmp(h->jb, 1);
}

#define TRY(h) ((push(&(h)), setjmp((h).jb)) == 0)

static int depth(int n, int v) {
  if (n == 0) raise_(v);
  return depth(n - 1, v) + 1;
}

static int guarded(int v) {
  handler h;
  if (TRY(h)) {
    int r = depth(2, v);
    pop();
    return r;
  }
  if (h.value == 13) raise_(h.value + 1); /* re-raise to the caller's handler */
  return -h.value;
}

int main(void) {
  handler outer;
  int sum = 0;
  if (TRY(outer)) {
    printf("guarded(5) = %d\n", guarded(5));
    for (int i = 0; i < 1000; i++) sum += guarded(i % 13);
    printf("sum %d, pushes %d, balanced %d\n", sum, pushes, top == &outer);
    guarded(13);
    printf("not reached\n");
    pop();
  } else {
    printf("outer caught %d, pushes %d, balanced %d\n", outer.value, pushes, top == NULL);
  }
  /* the comma's left operand may also be an ordinary expression with a value */
  int n = 0;
  jmp_buf jb;
  volatile int rounds = 0;
  if ((n++, setjmp(jb)) < 3) {
    rounds++;
    if (rounds < 3) longjmp(jb, rounds + 0);
  }
  printf("n %d, rounds %d\n", n, rounds);
  return 0;
}

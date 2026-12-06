/* the pattern Lua 5.4 raises its errors with (ldo.c): luaD_rawrunprotected chains a struct lua_longjmp onto the
   state's errorJmp, runs the function through a pointer inside LUAI_TRY (`if (setjmp(c->b) == 0) { a }`), and
   luaD_throw stores the status in the innermost lua_longjmp and longjmps to it. Here with a value stack, error objects
   (a message pushed on the stack), a protected call inside a protected call, an error rethrown from a handler, errors
   from inside "C functions" called through a table, and a status of 0 for success. */
#include <setjmp.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define LUA_OK 0
#define LUA_ERRRUN 2
#define LUA_ERRMEM 4

typedef struct lua_State lua_State;
typedef void (*Pfunc)(lua_State *L, void *ud);
typedef int (*lua_CFunction)(lua_State *L);

struct lua_longjmp {
  struct lua_longjmp *previous;
  jmp_buf b;
  volatile int status;
};

struct lua_State {
  struct lua_longjmp *errorJmp;
  int nCcalls;
  int top;
  const char *stack[64];
};

#define LUAI_THROW(L, c) longjmp((c)->b, 1)
#define LUAI_TRY(L, c, a) \
  if (setjmp((c)->b) == 0) { a }

static void luaD_throw(lua_State *L, int errcode) {
  if (L->errorJmp) {
    L->errorJmp->status = errcode;
    LUAI_THROW(L, L->errorJmp);
  }
  printf("PANIC: unprotected error: %s\n", L->top ? L->stack[L->top - 1] : "?");
  fflush(stdout);
  _Exit(1);
}

static int luaD_rawrunprotected(lua_State *L, Pfunc f, void *ud) {
  int oldnCcalls = L->nCcalls;
  struct lua_longjmp lj;
  lj.status = LUA_OK;
  lj.previous = L->errorJmp;
  L->errorJmp = &lj;
  LUAI_TRY(L, &lj, (*f)(L, ud););
  L->errorJmp = lj.previous;
  L->nCcalls = oldnCcalls;
  return lj.status;
}

static void push(lua_State *L, const char *s) { L->stack[L->top++] = s; }

static void luaG_runerror(lua_State *L, const char *msg) {
  push(L, msg);
  luaD_throw(L, LUA_ERRRUN);
}

/* "C functions" called through a table */
static int f_ok(lua_State *L) {
  push(L, "ok");
  return 1;
}
static int f_error(lua_State *L) {
  luaG_runerror(L, "attempt to call a nil value");
  return 0;
}
static int f_deep(lua_State *L) {
  char buf[200];
  L->nCcalls++;
  snprintf(buf, sizeof buf, "level %d", L->nCcalls);
  if (L->nCcalls >= 20) luaG_runerror(L, "stack overflow (C stack)");
  return f_deep(L) + 1;
}
static int f_mem(lua_State *L) {
  push(L, "not enough memory");
  luaD_throw(L, LUA_ERRMEM);
  return 0;
}
static const lua_CFunction functions[] = { f_ok, f_error, f_deep, f_mem };

struct CallS {
  int fn;
  int nres;
};
static void f_call(lua_State *L, void *ud) {
  struct CallS *c = (struct CallS *)ud;
  c->nres = functions[c->fn](L);
}

/* lua_pcall: run protected, on error leave only the error object above the old top */
static int lua_pcall(lua_State *L, int fn) {
  struct CallS c = { fn, -1 };
  int oldtop = L->top;
  int status = luaD_rawrunprotected(L, f_call, &c);
  if (status != LUA_OK) {
    const char *err = L->stack[L->top - 1];
    L->top = oldtop;
    push(L, err);
  }
  return status;
}

/* a protected call inside a protected call: the inner error is caught by the inner pcall; then an error from the
   handler goes to the outer one */
struct Nested {
  int inner_fn;
  int rethrow;
  int inner_status;
};
static void f_nested(lua_State *L, void *ud) {
  struct Nested *n = (struct Nested *)ud;
  n->inner_status = lua_pcall(L, n->inner_fn);
  printf("  inner pcall: status %d, top '%s'\n", n->inner_status, L->stack[L->top - 1]);
  if (n->rethrow && n->inner_status != LUA_OK) luaG_runerror(L, "error in error handling");
  push(L, "nested done");
}

int main(void) {
  lua_State L0 = { 0 };
  lua_State *L = &L0;
  for (int fn = 0; fn < 4; fn++) {
    L->nCcalls = 0;
    int st = lua_pcall(L, fn);
    printf("pcall %d: status %d, top %d '%s', errorJmp %s\n", fn, st, L->top, L->stack[L->top - 1], L->errorJmp ? "set" : "null");
  }
  for (int rethrow = 0; rethrow < 2; rethrow++) {
    struct Nested n = { 1, rethrow, -1 };
    int st = luaD_rawrunprotected(L, f_nested, &n);
    printf("outer: status %d (inner %d), top '%s', errorJmp %s\n", st, n.inner_status, L->stack[L->top - 1], L->errorJmp ? "set" : "null");
  }
  /* many errors in a row: the chain must always be back to empty */
  int errors = 0;
  for (int k = 0; k < 1000; k++) {
    L->top = 0;
    L->nCcalls = 0;
    if (lua_pcall(L, k % 4) != LUA_OK) errors++;
  }
  printf("1000 calls, %d errors, errorJmp %s\n", errors, L->errorJmp ? "set" : "null");
  /* finally an unprotected error: the panic */
  L->top = 0;
  luaG_runerror(L, "unprotected");
  return 0;
}

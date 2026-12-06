/* dlfcn.c — no dynamic loading in a WASI module (CTK-011, for QuickJS's native modules): dlopen and dlsym return
   null, and dlerror then gives the reason once, as POSIX says. */
#include <dlfcn.h>

static char *pending;
static char msg[] = "dynamic loading is not supported";

void *dlopen(const char *file, int mode) {
  (void)file, (void)mode;
  pending = msg;
  return 0;
}
void *dlsym(void *restrict handle, const char *restrict name) {
  (void)handle, (void)name;
  pending = msg;
  return 0;
}
int dlclose(void *handle) {
  (void)handle;
  pending = msg;
  return -1;
}
char *dlerror(void) {
  char *e = pending;
  pending = 0;
  return e;
}

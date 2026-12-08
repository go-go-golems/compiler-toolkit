/* loslib-wasi.c — Lua's os library (loslib.c, unchanged) on WASI, as ctk-c and the clang reference build compile it.
   Without LUA_USE_POSIX, loslib.c's os.tmpname uses ISO C's tmpnam and L_tmpnam, which wasi-libc (ctk-c's C library
   since CTK-018, and the reference's) leaves out: WASI has no temporary directory. This file gives loslib.c Lua's own
   POSIX definition of lua_tmpnam (mkstemp, the file closed and its name returned), with the template in the run's
   directory, "/", instead of /tmp; mkstemp is ours:../wasi/missing.c's, declared here because Lua's -std=c99 hides
   POSIX's declaration. LUA_USE_POSIX itself is not defined: it would also ask for popen, which WASI cannot have. */
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
int mkstemp(char *template);
#define LUA_TMPNAMBUFSIZE 32
#define lua_tmpnam(b, e) \
  { \
    strcpy(b, "/lua_XXXXXX"); \
    e = mkstemp(b); \
    if (e != -1) close(e); \
    e = (e == -1); \
  }
#include "loslib.c"

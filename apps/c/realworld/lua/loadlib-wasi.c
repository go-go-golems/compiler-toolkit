/* loadlib-wasi.c — Lua's package library (loadlib.c, unchanged) on WASI, as ctk-c and the clang reference build compile
   it. wasi-libc (ctk-c's C library since CTK-018, and the reference's) resolves a relative path against the current
   directory and gives the *at calls "." for an empty one (libc-bottom-half/sources/preopens.c), so fopen("") opens the
   current directory, where POSIX's open fails with ENOENT. package.searchpath's readable() would then find the empty
   template's "file" "", and attrib.lua asserts that a search with an empty template fails. readable()'s fopen, the
   only one in loadlib.c, refuses an empty name here as POSIX does. */
#include <errno.h>
#include <stdio.h>
static FILE *ctk_fopen(const char *name, const char *mode) {
  if (!*name) {
    errno = ENOENT;
    return NULL;
  }
  return fopen(name, mode);
}
#define fopen ctk_fopen
#include "loadlib.c"

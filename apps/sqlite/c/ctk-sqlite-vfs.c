/* ctk-sqlite-vfs.c — SQLite's operating system layer for a module without files (SQLITE_OS_OTHER=1): databases and
   temporary B-trees live in memory. The time and random numbers come from the two functions the module imports. */
#include "sqlite3.h"
#include <string.h>

#define CTK_IMPORT(name) __attribute__((import_module("host"), import_name(name)))
CTK_IMPORT("now") double host_now(void);                 /* milliseconds since 1970 */
CTK_IMPORT("random") void host_random(void *to, int n);  /* n random bytes */

static int memOpen(sqlite3_vfs *v, sqlite3_filename name, sqlite3_file *f, int flags, int *out) {
  f->pMethods = 0;
  return SQLITE_CANTOPEN;
}
static int memDelete(sqlite3_vfs *v, const char *name, int sync) { return SQLITE_OK; }
static int memAccess(sqlite3_vfs *v, const char *name, int flags, int *out) {
  *out = 0;
  return SQLITE_OK;
}
static int memFullPathname(sqlite3_vfs *v, const char *name, int n, char *out) {
  strncpy(out, name, (size_t)n);
  out[n - 1] = 0;
  return SQLITE_OK;
}
static int memRandomness(sqlite3_vfs *v, int n, char *out) {
  host_random(out, n);
  return n;
}
static int memSleep(sqlite3_vfs *v, int us) { return us; }
static int memCurrentTime(sqlite3_vfs *v, double *day) {
  *day = host_now() / 86400000.0 + 2440587.5;
  return SQLITE_OK;
}
static int memCurrentTimeInt64(sqlite3_vfs *v, sqlite3_int64 *ms) {
  *ms = (sqlite3_int64)host_now() + 210866760000000LL;
  return SQLITE_OK;
}

static sqlite3_vfs memVfs = {
  .iVersion = 2, .szOsFile = sizeof(sqlite3_file), .mxPathname = 512, .zName = "ctk-memory",
  .xOpen = memOpen, .xDelete = memDelete, .xAccess = memAccess, .xFullPathname = memFullPathname,
  .xRandomness = memRandomness, .xSleep = memSleep, .xCurrentTime = memCurrentTime, .xCurrentTimeInt64 = memCurrentTimeInt64,
};
int sqlite3_os_init(void) { return sqlite3_vfs_register(&memVfs, 1); }
int sqlite3_os_end(void) { return SQLITE_OK; }

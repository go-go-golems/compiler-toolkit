/* sqlite_repl.c — a SQL console over SQLite for the compiler workbench (CTK-026; ours, not SQLite's).
 *
 * A browser page may not block on input, so the page drives the console through exports instead of stdin:
 *
 *   repl_open()          open the database (":memory:", or argv[1] from WASI's args_get) and print the banner
 *   repl_buffer(n)       a buffer of at least n bytes for the next input (valid until the next call)
 *   repl_exec(n)         run the n bytes in the buffer as SQL (any number of statements); rows go to stdout as the
 *                        sqlite3 shell's list mode prints them (values joined by '|'), errors to stderr; returns
 *                        0, or 1 when a statement failed
 *
 * As a WASI command (_start), it reads all of stdin and runs it the same way, so a host that can block runs it too.
 * Built with SQLITE_OS_OTHER=1 and the workbench's copy of apps/c/realworld/sqlite/vfs.c (files in WASI's preopened
 * directory). */
#include "sqlite3.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static sqlite3 *db;
static char *buf;
static int cap;

static int row(void *unused, int n, char **values, char **names) {
  (void)unused;
  (void)names;
  for (int i = 0; i < n; i++) {
    if (i) fputc('|', stdout);
    fputs(values[i] ? values[i] : "", stdout);
  }
  fputc('\n', stdout);
  return 0;
}

static int run(const char *sql) {
  char *err = 0;
  int rc = sqlite3_exec(db, sql, row, 0, &err);
  fflush(stdout);
  if (rc != SQLITE_OK) {
    fprintf(stderr, "Error: %s\n", err ? err : sqlite3_errmsg(db));
    sqlite3_free(err);
    return 1;
  }
  return 0;
}

static void open_db(const char *name) {
  if (sqlite3_open(name, &db) != SQLITE_OK) {
    fprintf(stderr, "Error: cannot open %s: %s\n", name, sqlite3_errmsg(db));
    exit(1);
  }
  printf("SQLite version %s (compiled by ctk-c)\nConnected to %s.\n", sqlite3_libversion(), name);
  fflush(stdout);
}

__attribute__((import_module("wasi_snapshot_preview1"), import_name("args_sizes_get"))) int ctk_args_sizes_get(unsigned *argc, unsigned *size);
__attribute__((import_module("wasi_snapshot_preview1"), import_name("args_get"))) int ctk_args_get(char **argv, char *buf);

__attribute__((export_name("repl_open"))) void repl_open(void) {
  unsigned argc = 0, size = 0;
  const char *name = ":memory:";
  if (ctk_args_sizes_get(&argc, &size) == 0 && argc > 1) {
    char **argv = malloc((argc + 1) * sizeof *argv);
    char *b = malloc(size ? size : 1);
    if (argv && b && ctk_args_get(argv, b) == 0) name = argv[1];
  }
  open_db(name);
}

__attribute__((export_name("repl_buffer"))) char *repl_buffer(int n) {
  if (n + 1 > cap) {
    free(buf);
    cap = n + 1;
    buf = malloc(cap);
  }
  return buf;
}

__attribute__((export_name("repl_exec"))) int repl_exec(int n) {
  buf[n] = 0;
  return run(buf);
}

int main(int argc, char **argv) {
  open_db(argc > 1 ? argv[1] : ":memory:");
  size_t size = 4096, len = 0, got;
  char *text = malloc(size);
  while ((got = fread(text + len, 1, size - len - 1, stdin)) > 0) {
    len += got;
    if (size - len < 2) text = realloc(text, size *= 2);
  }
  text[len] = 0;
  int failed = run(text);
  sqlite3_close(db);
  return failed;
}

/* sqltest.c — runs SQL scripts on one database and checks the results we know (CTK-011, rung 5; ours, not SQLite's).
 *
 *   sqltest DATABASE SCRIPT…        DATABASE is a file name or :memory:
 *
 * Every statement of every script is run in order; each result row is printed as `[script:n] v1|v2|…` (NULL as
 * NULL, blobs as x'…', the rest as sqlite3_column_text gives it). A comment line `-- expect: TEXT` directly after a
 * statement is the expected result of that statement: its rows joined by `;`, their values by `|` (`-- expect:` with
 * nothing after it: no rows). A comment `-- error: TEXT` expects the statement to fail with a message that contains
 * TEXT. At the end, `PRAGMA integrity_check` on every attached database, and the line
 * `sqltest: N statements, K checked, F failed` (exit status 1 when F > 0 or a statement failed unexpectedly). */
#include "sqlite3.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static char *slurp(const char *path) {
  FILE *f = fopen(path, "rb");
  if (!f) return 0;
  size_t cap = 4096, n = 0;
  char *s = malloc(cap);
  size_t r;
  while ((r = fread(s + n, 1, cap - n - 1, f)) > 0) {
    n += r;
    if (cap - n < 2) s = realloc(s, cap *= 2);
  }
  fclose(f);
  s[n] = 0;
  return s;
}

/* a growing string */
typedef struct {
  char *s;
  size_t n, cap;
} Buf;
static void put(Buf *b, const char *s, size_t n) {
  if (b->n + n + 1 > b->cap) {
    while (b->n + n + 1 > b->cap) b->cap = b->cap ? b->cap * 2 : 256;
    b->s = realloc(b->s, b->cap);
  }
  memcpy(b->s + b->n, s, n);
  b->n += n;
  b->s[b->n] = 0;
}
static void puts0(Buf *b, const char *s) { put(b, s, strlen(s)); }

/* the text after `prefix` on the line that starts at `p` (after blanks), or NULL */
static const char *directive(const char *p, const char *prefix, size_t *len) {
  while (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n') p++;
  size_t k = strlen(prefix);
  if (strncmp(p, prefix, k)) return 0;
  p += k;
  if (*p == ' ') p++;
  const char *e = strchr(p, '\n');
  if (!e) e = p + strlen(p);
  while (e > p && (e[-1] == '\r' || e[-1] == ' ')) e--;
  *len = (size_t)(e - p);
  return p;
}

static int nStmt, nChecked, nFailed, nErrors;

static void runScript(sqlite3 *db, const char *name, const char *sql) {
  const char *p = sql;
  int n = 0;
  while (*p) {
    sqlite3_stmt *st = 0;
    const char *tail = 0;
    int rc = sqlite3_prepare_v2(db, p, -1, &st, &tail);
    if (!tail || tail == p) tail = p + strlen(p);
    if (rc == SQLITE_OK && !st) { /* only blanks and comments left */
      p = tail;
      continue;
    }
    n++;
    nStmt++;
    Buf out = {0};
    const char *err = 0;
    if (rc != SQLITE_OK) {
      err = sqlite3_errmsg(db);
    } else {
      int rows = 0;
      while ((rc = sqlite3_step(st)) == SQLITE_ROW) {
        Buf line = {0};
        int nc = sqlite3_column_count(st);
        for (int i = 0; i < nc; i++) {
          if (i) puts0(&line, "|");
          switch (sqlite3_column_type(st, i)) {
          case SQLITE_NULL:
            puts0(&line, "NULL");
            break;
          case SQLITE_BLOB: {
            const unsigned char *b = sqlite3_column_blob(st, i);
            int k = sqlite3_column_bytes(st, i);
            puts0(&line, "x'");
            for (int j = 0; j < k; j++) {
              char h[3];
              snprintf(h, sizeof h, "%02x", b[j]);
              puts0(&line, h);
            }
            puts0(&line, "'");
            break;
          }
          default:
            puts0(&line, (const char *)sqlite3_column_text(st, i));
          }
        }
        printf("[%s:%d] %s\n", name, n, line.s ? line.s : "");
        if (rows++) puts0(&out, ";");
        if (line.s) puts0(&out, line.s);
        free(line.s);
      }
      if (rc != SQLITE_DONE) err = sqlite3_errmsg(db);
    }
    if (err) printf("[%s:%d] error: %s\n", name, n, err);
    size_t len;
    const char *want = directive(tail, "-- expect:", &len);
    const char *werr = want ? 0 : directive(tail, "-- error:", &len);
    if (want) {
      nChecked++;
      const char *got = out.s ? out.s : "";
      if (err || strlen(got) != len || strncmp(got, want, len)) {
        nFailed++;
        printf("FAIL %s:%d: got \"%s\"%s%s, expected \"%.*s\"\n", name, n, got, err ? " and error " : "", err ? err : "", (int)len, want);
      }
    } else if (werr) {
      nChecked++;
      char *w = malloc(len + 1);
      memcpy(w, werr, len);
      w[len] = 0;
      if (!err || !strstr(err, w)) {
        nFailed++;
        printf("FAIL %s:%d: expected an error containing \"%s\", got %s\n", name, n, w, err ? err : "none");
      }
      free(w);
    } else if (err) {
      nErrors++;
    }
    free(out.s);
    sqlite3_finalize(st);
    p = tail;
  }
}

int main(int argc, char **argv) {
  if (argc < 3) {
    fprintf(stderr, "usage: %s DATABASE SCRIPT...\n", argv[0]);
    return 2;
  }
  sqlite3 *db;
  if (sqlite3_open(argv[1], &db) != SQLITE_OK) {
    fprintf(stderr, "sqltest: cannot open %s: %s\n", argv[1], sqlite3_errmsg(db));
    return 1;
  }
  printf("sqltest: SQLite %s\n", sqlite3_libversion());
  for (int i = 2; i < argc; i++) {
    char *sql = slurp(argv[i]);
    if (!sql) {
      fprintf(stderr, "sqltest: cannot read %s\n", argv[i]);
      return 1;
    }
    const char *base = strrchr(argv[i], '/');
    runScript(db, base ? base + 1 : argv[i], sql);
    free(sql);
  }
  runScript(db, "integrity", "PRAGMA integrity_check;\n-- expect: ok\n");
  printf("sqltest: %d statements, %d checked, %d failed, %d unexpected errors\n", nStmt, nChecked, nFailed, nErrors);
  sqlite3_close(db);
  return nFailed || nErrors;
}

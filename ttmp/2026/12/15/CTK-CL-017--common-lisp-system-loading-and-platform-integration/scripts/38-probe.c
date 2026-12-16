#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "sqlite3.h"

static int authorize(void *p, int action, const char *a, const char *b, const char *db, const char *origin) {
  return action == SQLITE_ATTACH || action == SQLITE_DETACH || action == SQLITE_PRAGMA ? SQLITE_DENY : SQLITE_OK;
}

static int inner(void *p, int n, char **v, char **names) {
  assert(n == 1 && !strcmp(v[0], "42") && !strcmp(names[0], "answer"));
  ++*(int *)p;
  return 0;
}

static int outer(void *p, int n, char **v, char **names) {
  int count = 0;
  assert(sqlite3_exec(p, "select 42 as answer", inner, &count, NULL) == SQLITE_OK);
  assert(count == 1 && !strcmp(v[0], "row"));
  return 1;
}

int main(void) {
  sqlite3 *db = NULL;
  assert(sqlite3_libversion_number() == 3054001);
  assert(sqlite3_open_v2(":memory:", &db,
    SQLITE_OPEN_CREATE | SQLITE_OPEN_READWRITE | SQLITE_OPEN_MEMORY | SQLITE_OPEN_PRIVATECACHE, NULL) == SQLITE_OK);
  assert(sqlite3_db_config(db, SQLITE_DBCONFIG_DEFENSIVE, 1, NULL) == SQLITE_OK);
  sqlite3_limit(db, SQLITE_LIMIT_ATTACHED, 0);
  assert(sqlite3_set_authorizer(db, authorize, NULL) == SQLITE_OK);
  assert(sqlite3_exec(db, "select 'row'", outer, db, NULL) == SQLITE_ABORT);
  puts("Nested query on the same in-memory connection completed before cancellation.");
  const char *denied[] = { "attach ':memory:' as other", "pragma temp_store=FILE", "vacuum into ':memory:'" };
  for (size_t i = 0; i < sizeof(denied)/sizeof(*denied); ++i) {
    int code = sqlite3_exec(db, denied[i], NULL, NULL, NULL);
    printf("%s -> %s (%s)\n", denied[i], sqlite3_errstr(code), sqlite3_errmsg(db));
    assert(code != SQLITE_OK);
  }
  assert(sqlite3_exec(db, "select 1", NULL, NULL, NULL) == SQLITE_OK);
  assert(sqlite3_close_v2(db) == SQLITE_OK);
}

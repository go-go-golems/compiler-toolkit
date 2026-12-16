/* Compiled after bridge.h against the reviewed amalgamation. The connection
 * is private and exclusively in memory. No filesystem path crosses the ABI. */
#include <sqlite3.h>

#if SQLITE_VERSION_NUMBER != 3054001
#error "Review the binding before changing SQLite versions"
#endif

static int restrict_database(void *data, int action, const char *arg1, const char *arg2,
                             const char *database, const char *source) {
  (void)data; (void)arg1; (void)arg2; (void)database; (void)source;
  switch (action) {
    case SQLITE_ATTACH: case SQLITE_DETACH: case SQLITE_PRAGMA: return SQLITE_DENY;
    default: return SQLITE_OK;
  }
}

static sqlite3 *open_database(const char **error) {
  sqlite3 *db = NULL;
  int flags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_MEMORY | SQLITE_OPEN_PRIVATECACHE;
  int rc = sqlite3_open_v2(":memory:", &db, flags, NULL);
  if (rc == SQLITE_OK) rc = sqlite3_db_config(db, SQLITE_DBCONFIG_DEFENSIVE, 1, NULL);
  if (rc == SQLITE_OK) {
    sqlite3_limit(db, SQLITE_LIMIT_ATTACHED, 0);
    rc = sqlite3_set_authorizer(db, restrict_database, NULL);
  }
  if (rc != SQLITE_OK) {
    *error = sqlite3_errstr(rc);
    if (db) sqlite3_close_v2(db);
    return NULL;
  }
  return db;
}

static void close_database(sqlite3 *db) { sqlite3_close_v2(db); }

typedef int (*row_function)(void *, ctk_strings, ctk_strings);
typedef struct { row_function visit; void *context; int stopped; } row_state;

static int deliver_row(void *data, int count, char **values, char **names) {
  row_state *state = data;
  ctk_strings row = { (size_t)count, (const char *const *)values };
  ctk_strings labels = { (size_t)count, (const char *const *)names };
  state->stopped = state->visit(state->context, row, labels);
  return state->stopped;
}

static int32_t execute_sql(sqlite3 *db, const char *sql, row_function visit, void *ctx, const char **error) {
  row_state state = { visit, ctx, 0 };
  int rc = sqlite3_exec(db, sql, deliver_row, &state, NULL);
  if (rc == SQLITE_ABORT && state.stopped) return 1;
  if (rc != SQLITE_OK) *error = sqlite3_errmsg(db);
  return 0;
}

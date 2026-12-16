/* The benchmark shares the production C connection and statement code.
 * Describe the two-field row type from bridge.h without importing Node. */
#include <stdint.h>
#include <stddef.h>
typedef struct { size_t count; const char *const *items; } ctk_strings;
#include "sqlite.c"

sqlite3 *bench_open(const char **error) {
  *error = NULL;
  return open_database(error);
}
void bench_close(sqlite3 *db) { close_database(db); }

/* Expose each field of both structs separately. The installed SBCL's
 * callback stub misread the struct-by-value count (39g-pointer-value). */
typedef int (*bench_visitor)(size_t, const char *const *, size_t, const char *const *);
static int bench_row(void *ctx, ctk_strings row, ctk_strings labels) {
  bench_visitor visit = *(bench_visitor *)ctx;
  return visit(row.count, row.items, labels.count, labels.items);
}

int32_t bench_exec(sqlite3 *db, const char *sql, bench_visitor visit, const char **error) {
  *error = NULL;
  return execute_sql(db, sql, bench_row, &visit, error);
}

// Exercise the driver's internal ownership boundary without exporting test
// hooks. Include the runtime to inspect live slots while a driver is suspended.
#include "runtime.c"
#include <assert.h>

static const uint8_t scalar[] = { CTKW_I64 };
static const uint8_t vector[] = { CTKW_V128, CTKW_I64 };
static const ctkw_type small = { 1, 1, scalar, scalar };
static const ctkw_type wide = { 2, 2, vector, vector };
static ctkw_func entry, active, finish, trap, narrow, nested, host;
static int fail;
static ctkw_tag tag = { 1, &small };

// Host adapter called when the target has no array entry. All three words
// must be copied back, even though one logical result is a vector.
static void adapter(uint64_t *slots, const ctkw_func *f) {
  assert(f == &host && slots[0] == 39 && slots[1] == 40 && slots[2] == 41);
  for (int j = 0; j < 3; j++) slots[j]++;
}
static void narrow_body(uint64_t *slots) {
  assert(tail_active->nslots == 1 && slots[0] == 0);
  slots[0] = 7;
}
static void nested_body(uint64_t *slots) {
  prepare_tail(&narrow, NULL);
}
static void trap_body(uint64_t *slots) {
  prepare_tail(&narrow, NULL);
  ctkw_trap(CTKW_TRAP_UNREACHABLE);
}

static void finish_body(uint64_t *slots) {
  assert(slots[0] == 11 && slots[1] == 12 && slots[2] == 13);
  uint64_t *p = prepare_tail(&host, adapter);
  for (int j = 0; j < 3; j++) {
    assert(!p[j]);
    p[j] = 39 + j;
  }
}

static void active_body(uint64_t *slots) {
  tail_request *outer = tail_active;
  assert(slots == outer->slots && outer->nslots == 3);
  uint64_t inner[] = { 0 };
  ctkw_tail_invoke(&nested, inner);
  assert(inner[0] == 7 && tail_active == outer);
  assert(tail_spare && tail_spare->capacity == 1);
  // A larger pending successor replaces a smaller spare. The active array
  // remains valid, including while the host re-enters and traps.
  uint64_t *next = prepare_tail(&finish, NULL);
  assert(next != slots && !tail_spare);
  next[0] = 11; next[1] = 12; next[2] = 13;
  tail_request *pending = tail_pending;
  assert(ctkw_call(&trap, inner) == CTKW_TRAP_UNREACHABLE);
  assert(tail_pending == pending && tail_active == outer && tail_depth == 1);
  assert(next[2] == 13);
  if (fail) ctkw_trap(CTKW_TRAP_UNREACHABLE);

  // Make the active slot the only root scanned by the exception collector.
  // Exclude conservative stack matches to make the test deterministic.
  uintptr_t top = stack_top;
  stack_top = 0;
  collect_exceptions(1, NULL);
  stack_top = top;
  assert(retained_count == 1 && (uintptr_t)retained_exceptions == slots[2]);
}
static void start(uint64_t *slots) {
  uint64_t *p = prepare_tail(&active, NULL);
  if (fail) return;
  ctkw_exception *exn = calloc(1, sizeof *exn + sizeof exn->fields[0]);
  assert(exn);
  exn->tag = &tag;
  ctkw_exn_raise(NULL, exn);
  ctkw_exn_clear(NULL, 1);
  p[2] = (uintptr_t)exn;
}
int main(void) {
  entry = (ctkw_func){ .array = start, .type = &wide };
  active = (ctkw_func){ .array = active_body, .type = &wide };
  finish = (ctkw_func){ .array = finish_body, .type = &wide };
  host = (ctkw_func){ .type = &wide };
  trap = (ctkw_func){ .array = trap_body, .type = &small };
  narrow = (ctkw_func){ .array = narrow_body, .type = &small };
  nested = (ctkw_func){ .array = nested_body, .type = &small };
  uint64_t slots[3] = { 0 };
  fail = 1;
  assert(ctkw_call(&entry, slots) == CTKW_TRAP_UNREACHABLE);
  assert(!tail_spare && !tail_active && !tail_pending && !tail_depth);
  fail = 0;
  assert(!ctkw_call(&entry, slots));
  assert(slots[0] == 40 && slots[1] == 41 && slots[2] == 42);
  assert(!tail_spare && !tail_active && !tail_pending && !tail_depth);
  collect_exceptions(0, NULL);
  assert(retained_count == 0);
}

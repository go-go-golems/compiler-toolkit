// Linux, glibc and a 64-bit Node runtime. Aggregate in this process and never
// export a mapping address, raw path, or other process's records.
#define _GNU_SOURCE
#include <node_api.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <malloc.h>
#include <limits.h>

enum { SPACE, RSS, ANON, DIRTY, HUGE, LAZY, SWAP, COUNT, WIDTH };
enum { HEAP, STACK, WINDOW, FILEMAP, EXEC, OTHER, RW };
enum { BINS = RW + CHAR_BIT * sizeof(size_t), ALLOCATOR = 5, LENGTH = WIDTH * BINS + ALLOCATOR };
static const char *fields[COUNT] = {
  "Size:", "Rss:", "Anonymous:", "Private_Dirty:", "AnonHugePages:", "LazyFree:", "Swap:"
};

static int classify(const char *path, const char *mode) {
  if (strstr(path, "[heap]")) return HEAP;
  if (strstr(path, "[stack]")) return STACK;
  if (strstr(path, "/ctk-window-")) return WINDOW;
  if (path[0] == '/') return FILEMAP;
  if (mode[2] == 'x') return EXEC;
  return !strcmp(mode, "rw-p") ? RW : OTHER;
}

static int append(double *totals, int group, size_t *values, unsigned seen) {
  if (group < 0) return 1;
  if (seen != ((1u << COUNT) - 1u) || !values[SPACE]) return 0;
  // Each writable anonymous VMA enters the bin for floor(log2(size KiB)).
  if (group == RW)
    for (size_t n = values[SPACE]; n > 1; n >>= 1) group++;
  totals += group * WIDTH;
  for (size_t i = 0; i < COUNT; i++) totals[i] += values[i] * 1024.0;
  totals[COUNT]++;
  return 1;
}

static int pages(double *totals) {
  FILE *f = fopen("/proc/self/smaps", "r");
  if (!f) return 0;
  int group = -1, ok = 1;
  unsigned seen = 0;
  size_t bytes = 0, value[COUNT];
  char *line = NULL;
  while (getline(&line, &bytes, f) >= 0) {
    char perms[5];
    int at = 0;
    // Crossing a header finalizes the previous accounting record.
    if (sscanf(line, "%*[0-9a-f]-%*[0-9a-f] %4[rwxps-] %*s %*s %*s %n", perms, &at) == 1 && at) {
      if (!append(totals, group, value, seen)) { ok = 0; break; }
      group = classify(line + at, perms);
      seen = 0;
      continue;
    }
    for (size_t i = 0; i < COUNT; i++) {
      size_t n = strlen(fields[i]);
      if (strncmp(line, fields[i], n)) continue;
      if (sscanf(line + n, "%zu", &value[i]) == 1) seen |= 1u << i;
      break;
    }
  }
  ok = ok && feof(f) && group >= 0 && append(totals, group, value, seen);
  free(line);
  fclose(f);
  return ok;
}

static napi_value capture(napi_env env, napi_callback_info info) {
  size_t argc = 1, n, offset;
  napi_value input, buffer, result;
  napi_typedarray_type type;
  bool ordinary, detached;
  void *data;
  if (napi_get_cb_info(env, info, &argc, &input, NULL, NULL) != napi_ok || argc != 1 ||
      napi_get_typedarray_info(env, input, &type, &n, &data, &buffer, &offset) != napi_ok ||
      type != napi_float64_array || n != LENGTH || !data || ((uintptr_t)data % sizeof(double)) ||
      napi_is_arraybuffer(env, buffer, &ordinary) != napi_ok || !ordinary ||
      napi_is_detached_arraybuffer(env, buffer, &detached) != napi_ok || detached) {
    napi_throw_error(env, NULL, "expected a private residency sample buffer");
    return NULL;
  }
  struct mallinfo2 m = mallinfo2();
  double *out = data;
  memset(out, 0, LENGTH*sizeof(double));
  out[0] = m.arena;
  out[1] = m.uordblks;
  out[2] = m.fordblks;
  out[3] = m.hblkhd;
  out[4] = m.hblks;
  if (!pages(out + ALLOCATOR)) {
    napi_throw_error(env, NULL, "incomplete process residency sample");
    return NULL;
  }
  if (napi_get_undefined(env, &result) != napi_ok) return NULL;
  return result;
}

NAPI_MODULE_INIT() {
  napi_value fn;
  if (napi_create_function(env, "capture", NAPI_AUTO_LENGTH, capture, NULL, &fn) != napi_ok) return NULL;
  return fn;
}

// Trace strong fields between host-owner callbacks. The caller owns every
// buffer. No callback, resize or retained pointer during one advance.
#include <node_api.h>
#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>

typedef struct { void *data; size_t n, bytes; } view;

static bool read_view(napi_env env, napi_value arg, napi_typedarray_type expected,
                      size_t width, view *out) {
  napi_typedarray_type type;
  napi_value buffer;
  bool plain, detached;
  size_t offset, size;
  if (napi_get_typedarray_info(env, arg, &type, &out->n, &out->data, &buffer, &offset) != napi_ok ||
      type != expected || napi_is_arraybuffer(env, buffer, &plain) != napi_ok || !plain ||
      napi_is_detached_arraybuffer(env, buffer, &detached) != napi_ok || detached ||
      napi_get_arraybuffer_info(env, buffer, NULL, &size) != napi_ok ||
      offset > size || out->n > (size - offset) / width ||
      (out->n && (!out->data || (uintptr_t)out->data % width))) return false;
  out->bytes = out->n * width;
  return true;
}

static bool overlaps(view a, view b) {
  if (!a.bytes || !b.bytes) return false;
  uintptr_t x = (uintptr_t)a.data, y = (uintptr_t)b.data;
  return x < y ? y - x < a.bytes : x - y < b.bytes;
}

static napi_value failure(napi_env env, const char *message) {
  napi_throw_error(env, NULL, message);
  return NULL;
}

static bool index_at(double raw, size_t end, size_t *index) {
  if (!(raw >= 0 && raw <= (double)end)) return false;
  *index = (size_t)raw;
  return (double)*index == raw;
}

static napi_value advance(napi_env env, napi_callback_info info) {
  enum { ARENA, START, TYPE, INDEX, STRONG, SYMBOL, WATCH, MARK, QUEUE, ARGC };
  napi_value args[ARGC], result;
  size_t argc = ARGC;
  view v[ARGC];
  const napi_typedarray_type expected[] = {
    napi_bigint64_array, napi_float64_array, napi_uint8_array, napi_uint32_array,
    napi_uint8_array, napi_bigint64_array, napi_uint8_array, napi_uint8_array, napi_uint32_array
  };
  const size_t width[] = {8, 8, 1, 4, 1, 8, 1, 1, 4};
  if (napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc != ARGC)
    return failure(env, "expected heap scan views");
  for (size_t k = 0; k < ARGC; k++) {
    if (!read_view(env, args[k], expected[k], width[k], v + k))
      return failure(env, "invalid heap scan view");
    if (k >= MARK) for (size_t j = 0; j < k; j++) {
      if (overlaps(v[j], v[k])) return failure(env, "aliased heap scan scratch");
    }
  }
  const size_t n = v[TYPE].n, keys = v[SYMBOL].n, words = v[ARENA].n, buckets = v[INDEX].n;
  if (n > UINT32_MAX || keys > UINT32_MAX - n || v[START].n != n + 1 ||
      v[WATCH].n != n || v[MARK].n != n + keys || v[QUEUE].n != 2 + n + keys ||
      buckets < 2 * n) return failure(env, "invalid heap scan extent");
  const int64_t *arena = v[ARENA].data, *symbols = v[SYMBOL].data;
  const double *starts = v[START].data;
  const uint8_t *types = v[TYPE].data, *watch = v[WATCH].data, *strong = v[STRONG].data;
  const uint32_t *index = v[INDEX].data;
  uint8_t *marks = v[MARK].data;
  uint32_t *queue = v[QUEUE].data;
  size_t head = queue[0], tail = queue[1];
  if (head > tail || tail > n + keys) return failure(env, "invalid heap scan frontier");
  while (head < tail) {
    size_t id = queue[2 + head];
    if (id >= n + keys || !marks[id]) return failure(env, "invalid heap scan slot");
    if (id >= n || watch[id]) break;
    head++;
    size_t start, end;
    if (!index_at(starts[id], words, &start) || !index_at(starts[id+1], words, &end) ||
        start >= end || types[id] >= v[STRONG].n) return failure(env, "invalid heap scan bounds");
    size_t first = strong[types[id]];
    if (!first) continue;
    if (first > end - start) return failure(env, "invalid heap scan layout");
    for (size_t p = start + first; p < end; p++) {
      int64_t w = arena[p];
      size_t next;
      if ((w & 3) == 3 && (w & 15) != 11) {
        // Same high-product selection as Heap.bucket, with a full-key
        // comparison at every probe and a bound even for corrupt indexes.
        uint32_t key = (uint32_t)w ^ (uint32_t)((uint64_t)w >> 32);
        uint32_t hash = key * UINT32_C(0x9e3779b9);
        size_t b = (size_t)(hash * (buckets / 4294967296.0));
        size_t probes = 0;
        for (;;) {
          if (b >= buckets || probes++ >= buckets || !index[b])
            return failure(env, "unknown heap handle");
          next = index[b] - 1;
          size_t at;
          if (next >= n || !index_at(starts[next], words, &at) || at >= words)
            return failure(env, "invalid heap scan index");
          if (arena[at] == w) break;
          if (++b == buckets) b = 0;
        }
      } else {
        size_t lo = 0, hi = keys;
        while (lo < hi) {
          size_t mid = lo + (hi-lo)/2;
          if (symbols[mid] < w) lo = mid+1;
          else hi = mid;
        }
        if (lo == keys || symbols[lo] != w) continue;
        next = n + lo;
      }
      if (!marks[next]) {
        if (tail >= n + keys) return failure(env, "heap scan queue is full");
        marks[next] = 1;
        queue[2 + tail++] = (uint32_t)next;
      }
    }
  }
  queue[0] = (uint32_t)head;
  queue[1] = (uint32_t)tail;
  if (napi_get_undefined(env, &result) != napi_ok) return NULL;
  return result;
}

NAPI_MODULE_INIT() {
  napi_value fn;
  if (napi_create_function(env, "advance", NAPI_AUTO_LENGTH, advance, NULL, &fn) != napi_ok) return NULL;
  return fn;
}

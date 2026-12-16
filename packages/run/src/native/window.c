// Private Node-API loader for the images checked and linked by window-image.ts.
// No guest instantiation, callbacks, signal handlers or process-wide registry.
#include <node_api.h>
#include <dlfcn.h>
#include <limits.h>
#include <stdlib.h>
#include <string.h>
#include "runtime.h"

typedef struct {
  void *image;
  const ctkw_module *module;
  uint32_t words[];
} window;

static const napi_type_tag tag = { UINT64_C(0xc47fcc65b5884103), UINT64_C(0xbebaca07c52817a3) };

static napi_value fail(napi_env env, const char *message) {
  napi_throw_error(env, NULL, message);
  return NULL;
}

static void release(napi_env env, void *data, void *hint) {
  window *w = data;
  dlclose(w->image);
  free(w);
}

static window *handle(napi_env env, napi_value object) {
  bool match;
  void *data;
  if (napi_check_object_type_tag(env, object, &tag, &match) != napi_ok || !match ||
      napi_unwrap(env, object, &data) != napi_ok) return NULL;
  return data;
}

static napi_value close_window(napi_env env, napi_callback_info info) {
  napi_value self;
  if (napi_get_cb_info(env, info, NULL, NULL, &self, NULL) != napi_ok)
    return fail(env, "invalid native window");
  if (handle(env, self)) {
    void *data;
    if (napi_remove_wrap(env, self, &data) != napi_ok) return fail(env, "cannot close native window");
    release(env, data, NULL);
  }
  return NULL;
}

static napi_value invoke(napi_env env, napi_callback_info info) {
  size_t argc = 2, count, offset, size;
  napi_value self, argv[2], buffer;
  if (napi_get_cb_info(env, info, &argc, argv, &self, NULL) != napi_ok || argc != 2)
    return fail(env, "expected a function index and a BigInt64Array");
  window *w = handle(env, self);
  if (!w) return fail(env, "native window is closed");
  const ctkw_module *m = w->module;
  double index;
  if (napi_get_value_double(env, argv[0], &index) != napi_ok ||
      !(index >= 0 && index < m->nfuncs) || index != (size_t)index)
    return fail(env, "invalid native window function index");
  size_t i = (size_t)index;
  uint64_t bytes = (uint64_t)w->words[i] * sizeof(uint64_t);
  napi_typedarray_type type;
  bool plain, detached;
  void *data;
  if (napi_get_typedarray_info(env, argv[1], &type, &count, &data, &buffer, &offset) != napi_ok ||
      type != napi_bigint64_array || napi_is_arraybuffer(env, buffer, &plain) != napi_ok || !plain ||
      napi_is_detached_arraybuffer(env, buffer, &detached) != napi_ok || detached ||
      napi_get_arraybuffer_info(env, buffer, NULL, &size) != napi_ok || offset > size ||
      bytes > size - offset || count < w->words[i] || (bytes && !data) || (uintptr_t)data % sizeof(uint64_t))
    return fail(env, "expected a non-shared BigInt64Array covering the native window");

  // data is already adjusted for the view's byteOffset. Only the proved prefix
  // is addressable. No Node call or stored host pointer survives this interval.
  uint64_t base = (uintptr_t)data;
  memcpy(m->ctx + CTX_MEMBASE, &base, sizeof base);
  memcpy(m->ctx + CTX_MEMSIZE, &bytes, sizeof bytes);
  m->array[i](NULL);
  memset(m->ctx + CTX_MEMBASE, 0, sizeof base);
  memset(m->ctx + CTX_MEMSIZE, 0, sizeof bytes);
  return NULL;
}

// Descriptor fields come from trusted compiler output. An array entry exists
// exactly for an exported function. Check every entry before exposing the handle.
static bool valid(const ctkw_module *m, const uint32_t *words, size_t count) {
  if (!m || m->abi_version != CTKW_ABI_VERSION || !m->ctx || m->ctx_size < CTX_MEMSIZE + sizeof(uint64_t) ||
      m->nfuncs != count || !m->array || !m->functype || !m->types || m->nimports || m->start != -1 ||
      m->ntables || m->nglobals || m->ntags || m->ndatas || m->nelems || m->nmems != 1 ||
      m->mem_min > (UINT64_C(1) << 32) / CTKW_PAGE || m->nexports < count || !m->exports) return false;
  for (size_t i = 0; i < m->nexports; i++) {
    const ctkw_export_desc *e = &m->exports[i];
    if (e->kind == CTKW_MEMORY && !e->index) continue;
    if (e->kind != CTKW_FUNC || e->index >= count) return false;
  }
  for (size_t i = 0; i < count; i++) {
    uint64_t type = m->functype[i];
    if (type >= m->ntypes || m->types[type].nparams || m->types[type].nresults ||
        !m->array[i] || words[i] > m->mem_min * CTKW_PAGE / sizeof(uint64_t)) return false;
  }
  return true;
}

static napi_value load(napi_env env, napi_callback_info info) {
  size_t argc = 2, length, count;
  napi_value argv[2], self;
  napi_typedarray_type type;
  char path[PATH_MAX];
  void *words;
  if (napi_get_cb_info(env, info, &argc, argv, NULL, NULL) != napi_ok || argc != 2 ||
      napi_get_value_string_utf8(env, argv[0], NULL, 0, &length) != napi_ok || length >= sizeof path ||
      napi_get_value_string_utf8(env, argv[0], path, sizeof path, NULL) != napi_ok ||
      napi_get_typedarray_info(env, argv[1], &type, &count, &words, NULL, NULL) != napi_ok ||
      type != napi_uint32_array || !count || !words || count > (SIZE_MAX - sizeof(window)) / sizeof(uint32_t))
    return fail(env, "invalid native window image or widths");
  void *image = dlopen(path, RTLD_NOW | RTLD_LOCAL);
  if (!image) return fail(env, dlerror());
  const ctkw_module *m = dlsym(image, "ctkw_module_desc");
  if (!valid(m, words, count)) {
    dlclose(image);
    return fail(env, "invalid native window descriptor");
  }
  window *w = malloc(sizeof(window) + count * sizeof(uint32_t));
  if (!w) {
    dlclose(image);
    return fail(env, "cannot allocate native window");
  }
  w->image = image;
  w->module = m;
  memcpy(w->words, words, count * sizeof(uint32_t));
  const napi_property_descriptor methods[] = {
    { .utf8name = "invoke", .method = invoke },
    { .utf8name = "close", .method = close_window },
  };
  if (napi_create_object(env, &self) != napi_ok ||
      napi_type_tag_object(env, self, &tag) != napi_ok ||
      napi_define_properties(env, self, sizeof methods / sizeof methods[0], methods) != napi_ok ||
      napi_wrap(env, self, w, release, NULL, NULL) != napi_ok) {
    release(env, w, NULL);
    return fail(env, "cannot create native window");
  }
  return self;
}

static napi_value init(napi_env env, napi_value exports) {
  napi_value fn;
  if (napi_create_function(env, "load", NAPI_AUTO_LENGTH, load, NULL, &fn) != napi_ok) return NULL;
  return fn;
}
NAPI_MODULE(window, init)

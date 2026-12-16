// A design experiment on one known generated module. No external paths or
// callable pointers from JavaScript. Both functions receive the same input.
#include <node_api.h>
#include "runtime.h"
#include <string.h>

extern const ctkw_module ctkw_module_desc;

static napi_value run(napi_env env, napi_callback_info info) {
  const ctkw_module *m = &ctkw_module_desc;
  size_t argc = 1, count;
  napi_value arg;
  napi_typedarray_type type;
  void *data, *which;
  if (napi_get_cb_info(env, info, &argc, &arg, NULL, &which) != napi_ok || argc != 1 ||
      napi_get_typedarray_info(env, arg, &type, &count, &data, NULL, NULL) != napi_ok ||
      type != napi_bigint64_array || !data || count != m->types[m->functype[0]].nparams) {
    napi_throw_error(env, NULL, "wrong word count");
    return NULL;
  }
  if (!which) {
    m->array[0](data);
  } else {
    // ABI v4 context fields MEMBASE and MEMSIZE. This test kernel has
    // exclusively constant accesses to the lanes 0 through count - 1.
    const uint64_t header[] = { (uint64_t)(uintptr_t)data, count * 8 };
    memcpy(m->ctx, header, sizeof header);
    m->array[1](NULL);
    memset(m->ctx, 0, sizeof header);
  }
  return arg;
}

static napi_value init(napi_env env, napi_value exports) {
  const ctkw_module *m = &ctkw_module_desc;
  if (m->abi_version != CTKW_ABI_VERSION || m->nfuncs != 2 || m->nimports ||
      m->ctx_size < 16 || !m->array[0] || !m->array[1] ||
      m->types[m->functype[0]].nparams != m->types[m->functype[0]].nresults ||
      m->types[m->functype[1]].nparams || m->types[m->functype[1]].nresults) {
    napi_throw_error(env, NULL, "expected the transport probe module");
    return NULL;
  }
  const char *names[] = { "lanes", "memory" };
  for (size_t i = 0; i < 2; i++) {
    napi_value fn;
    if (napi_create_function(env, names[i], NAPI_AUTO_LENGTH, run, (void *)(uintptr_t)i, &fn) != napi_ok ||
        napi_set_named_property(env, exports, names[i], fn) != napi_ok) return NULL;
  }
  return exports;
}
NAPI_MODULE(transport, init)

// CL-016 preflight. IMAGE names one generated, compiler-owned image with one leaf.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <node_api.h>
#include <string.h>
#include "runtime.h"

static napi_value probe(napi_env env, napi_callback_info info) {
  void *so = dlopen(IMAGE, RTLD_NOW | RTLD_LOCAL);
  if (!so) { napi_throw_error(env, NULL, dlerror()); return NULL; }
  const ctkw_module *m = dlsym(so, "ctkw_module_desc");
  if (!m || m->abi_version != CTKW_ABI_VERSION || m->nfuncs != 1 || !m->array[0]) {
    dlclose(so);
    napi_throw_error(env, NULL, "missing array entry");
    return NULL;
  }
  uint64_t word = (uint64_t)-2, ctx[] = { (uintptr_t)&word, sizeof word };
  memcpy(m->ctx, ctx, sizeof ctx);
  m->array[0](NULL);
  memset(m->ctx, 0, sizeof ctx);
  if (dlclose(so) || dlopen(IMAGE, RTLD_NOW | RTLD_NOLOAD) || word != UINT64_MAX) {
    napi_throw_error(env, NULL, "unexpected result or live mapping");
    return NULL;
  }
  return NULL;
}

static napi_value init(napi_env env, napi_value exports) {
  napi_value fn;
  if (napi_create_function(env, "probe", NAPI_AUTO_LENGTH, probe, NULL, &fn) != napi_ok) return NULL;
  return fn;
}
NAPI_MODULE(probe, init)

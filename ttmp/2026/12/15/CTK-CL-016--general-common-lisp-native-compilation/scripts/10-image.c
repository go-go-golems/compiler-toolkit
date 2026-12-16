// CL-016 preflight. IMAGE names one generated, compiler-owned image with one leaf.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <node_api.h>
#include <string.h>
#include <stdlib.h>
#include "runtime.h"

static void release(napi_env env, void *data, void *hint) { free(data); }
static napi_value probe(napi_env env, napi_callback_info info) {
  // Check the Node-API primitives used for a private loader handle and
  // the distinction between ArrayBuffer and SharedArrayBuffer views.
  static const napi_type_tag tag = { 1, 2 };
  size_t argc = 1;
  napi_value view, buffer, holder;
  void *state = malloc(1), *found;
  bool match, plain;
  if (napi_get_cb_info(env, info, &argc, &view, NULL, NULL) != napi_ok ||
      napi_get_typedarray_info(env, view, NULL, NULL, NULL, &buffer, NULL) != napi_ok ||
      napi_is_arraybuffer(env, buffer, &plain) != napi_ok ||
      napi_create_object(env, &holder) != napi_ok ||
      napi_type_tag_object(env, holder, &tag) != napi_ok ||
      napi_wrap(env, holder, state, release, NULL, NULL) != napi_ok ||
      napi_check_object_type_tag(env, holder, &tag, &match) != napi_ok || !match ||
      napi_unwrap(env, holder, &found) != napi_ok || found != state) {
    napi_throw_error(env, NULL, "could not check the private holder or view");
    return NULL;
  }
  if (!plain) {
    napi_throw_error(env, NULL, "shared view");
    return NULL;
  }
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

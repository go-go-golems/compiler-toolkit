// CL-016 design probe. Change one caller-owned i64 lane in a synchronous call.
#include <node_api.h>
#include <stdint.h>

static napi_value stamp(napi_env env, napi_callback_info info) {
  size_t argc = 1, count;
  napi_value arg;
  napi_typedarray_type type;
  void *data;
  if (napi_get_cb_info(env, info, &argc, &arg, NULL, NULL) != napi_ok || argc != 1 ||
      napi_get_typedarray_info(env, arg, &type, &count, &data, NULL, NULL) != napi_ok ||
      type != napi_bigint64_array || count != 2 || !data) {
    napi_throw_error(env, NULL, "expected two signed lanes");
    return NULL;
  }
  uint64_t *words = data;
  words[1] = words[0] ^ UINT64_C(1);
  return arg;
}

static napi_value init(napi_env env, napi_value exports) {
  napi_value fn;
  if (napi_create_function(env, "stamp", NAPI_AUTO_LENGTH, stamp, NULL, &fn) != napi_ok) return NULL;
  return fn;
}
NAPI_MODULE(probe, init)

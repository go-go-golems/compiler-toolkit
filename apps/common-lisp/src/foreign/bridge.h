/* Runtime for generated, trusted, synchronous Node-API bindings.
 * Every pointer received from JS is checked and copied or borrowed through a
 * typed external. No callback or address into JS memory escapes a call. */
#ifndef CTK_LISP_BRIDGE_H
#define CTK_LISP_BRIDGE_H
#include <node_api.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

typedef struct { size_t count; const char *const *items; } ctk_strings;
typedef struct { uint8_t *data; size_t count; } ctk_copy;

static inline napi_value ctk_failure(napi_env env, const char *message) {
  bool pending = false;
  if (napi_is_exception_pending(env, &pending) == napi_ok && !pending)
    napi_throw_error(env, NULL, message);
  return NULL;
}

static inline bool ctk_signed(napi_env env, napi_value arg, int64_t min, int64_t max, int64_t *value) {
  bool exact;
  return napi_get_value_bigint_int64(env, arg, value, &exact) == napi_ok &&
         exact && *value >= min && *value <= max;
}

static inline bool ctk_unsigned(napi_env env, napi_value arg, uint64_t max, uint64_t *value) {
  bool exact;
  return napi_get_value_bigint_uint64(env, arg, value, &exact) == napi_ok && exact && *value <= max;
}

static inline bool ctk_bytes(napi_env env, napi_value arg, ctk_copy *out) {
  napi_value buffer;
  napi_typedarray_type type;
  size_t count, offset, size;
  bool plain, detached;
  void *data;
  if (napi_get_typedarray_info(env, arg, &type, &count, &data, &buffer, &offset) != napi_ok ||
      type != napi_uint8_array || napi_is_arraybuffer(env, buffer, &plain) != napi_ok || !plain ||
      napi_is_detached_arraybuffer(env, buffer, &detached) != napi_ok || detached ||
      napi_get_arraybuffer_info(env, buffer, NULL, &size) != napi_ok ||
      offset > size || count > size - offset || (count && !data)) return false;
  out->data = malloc(count ? count : 1);
  if (!out->data) return false;
  if (count) memcpy(out->data, data, count);
  out->count = count;
  return true;
}

static inline bool ctk_text(napi_env env, napi_value arg, ctk_copy *out) {
  size_t size;
  if (napi_get_value_string_utf8(env, arg, NULL, 0, &size) != napi_ok || size == SIZE_MAX) return false;
  out->data = malloc(size + 1);
  return out->data &&
    napi_get_value_string_utf8(env, arg, (char *)out->data, size + 1, &out->count) == napi_ok &&
    size == out->count && !memchr(out->data, 0, size);
}

/* An external owns one allocation. Explicit release clears its pointer. The
 * finalizer also covers a host dropping a whole Session without closing it. */
typedef void (*ctk_dispose)(void *);
typedef struct { void *value; ctk_dispose dispose; } ctk_box;

static inline void ctk_retire(ctk_box *box) {
  void *value = box->value;
  box->value = NULL;
  if (value) box->dispose(value);
}

static inline void ctk_finalize(napi_env env, void *data, void *hint) {
  (void)env; (void)hint;
  ctk_retire(data);
  free(data);
}

static inline napi_value ctk_adopt(napi_env env, void *value, const napi_type_tag *tag, ctk_dispose dispose) {
  napi_value handle;
  if (!value) return ctk_failure(env, "foreign operation returned a null handle");
  ctk_box *box = malloc(sizeof(*box));
  if (!box) { dispose(value); return ctk_failure(env, "cannot allocate a foreign handle"); }
  *box = (ctk_box){ value, dispose };
  if (napi_create_external(env, box, ctk_finalize, NULL, &handle) != napi_ok) {
    ctk_finalize(env, box, NULL);
    return ctk_failure(env, "cannot create a foreign handle");
  }
  if (napi_type_tag_object(env, handle, tag) != napi_ok) {
    ctk_retire(box); /* the external now owns the box */
    return ctk_failure(env, "cannot mark a foreign handle");
  }
  return handle;
}

static inline ctk_box *ctk_borrow(napi_env env, napi_value arg, const napi_type_tag *tag) {
  bool matches;
  void *data;
  if (napi_check_object_type_tag(env, arg, tag, &matches) != napi_ok || !matches ||
      napi_get_value_external(env, arg, &data) != napi_ok || !data) return NULL;
  ctk_box *box = data;
  return box->value ? box : NULL;
}

static inline napi_value ctk_close(napi_env env, napi_callback_info info, const napi_type_tag *tag) {
  napi_value arg;
  size_t argc = 1;
  if (napi_get_cb_info(env, info, &argc, &arg, NULL, NULL) != napi_ok || argc != 1)
    return ctk_failure(env, "expected one foreign handle");
  ctk_box *box = ctk_borrow(env, arg, tag);
  if (!box) return ctk_failure(env, "expected a live typed external");
  ctk_retire(box);
  return NULL;
}

static inline bool ctk_string(napi_env env, const char *value, napi_value *out) {
  if (!value) return napi_get_null(env, out) == napi_ok;
  return napi_create_string_utf8(env, value, NAPI_AUTO_LENGTH, out) == napi_ok;
}

static inline bool ctk_vector(napi_env env, ctk_strings values, napi_value *out) {
  if (values.count > UINT32_MAX || (values.count && !values.items) ||
      napi_create_array_with_length(env, values.count, out) != napi_ok) return false;
  for (size_t i = 0; i < values.count; i++) {
    napi_value value;
    if (!ctk_string(env, values.items[i], &value) ||
        napi_set_element(env, *out, (uint32_t)i, value) != napi_ok) return false;
  }
  return true;
}

/* Each callback invocation gets a fresh handle scope, even in a long scan.
 * Ordinary Lisp exits already became a stop decision in HostCall. An unexpected
 * Node-API failure also cancels the C operation before reporting an error. */
typedef struct { napi_env env; napi_value function; bool failed; } ctk_visitor;

static inline int ctk_visit(ctk_visitor *cb, napi_handle_scope scope, bool ready, size_t count, napi_value *args) {
  napi_env env = cb->env;
  napi_value self, result;
  int32_t stop = 1;
  if (!ready || napi_get_undefined(env, &self) != napi_ok ||
      napi_call_function(env, self, cb->function, count, args, &result) != napi_ok ||
      napi_get_value_int32(env, result, &stop) != napi_ok) {
    bool pending;
    napi_value exception;
    if (napi_is_exception_pending(env, &pending) == napi_ok && pending)
      napi_get_and_clear_last_exception(env, &exception);
    cb->failed = true;
  }
  if (napi_close_handle_scope(env, scope) != napi_ok) cb->failed = true;
  return cb->failed || stop != 0;
}

#endif

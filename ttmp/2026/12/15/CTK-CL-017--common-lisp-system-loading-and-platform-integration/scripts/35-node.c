#include <node_api.h>
#include <stdint.h>
#include "sqlite3.h"

typedef struct { napi_env env; napi_value fn; int count; } Call;

static int row(void *data, int count, char **values, char **names) {
  Call *call = data;
  napi_env env = call->env;
  napi_value args[3], result, self;
  napi_handle_scope scope;
  int32_t stop = 0;
  if (count != 3 || napi_open_handle_scope(env, &scope) != napi_ok) return 1;
  for (int i = 0; i < count; i++) {
    napi_status ok = values[i] ? napi_create_string_utf8(env, values[i], NAPI_AUTO_LENGTH, &args[i])
                               : napi_get_null(env,&args[i]);
    if (ok != napi_ok) goto finish;
  }
  if (napi_get_undefined(env,&self) == napi_ok &&
      napi_call_function(env,self,call->fn,3,args,&result) == napi_ok &&
      napi_get_value_int32(env,result,&stop) == napi_ok && stop) call->count++;
finish:
  napi_close_handle_scope(env,scope);
  return stop != 0;
}

static napi_value probe(napi_env env, napi_callback_info info) {
  napi_value args[3], handle, version;
  napi_typedarray_type type;
  size_t count = 3, length;
  int64_t value;
  bool exact, tagged;
  void *data, *pointer;
  sqlite3 *db = NULL;
  const napi_type_tag tag = {1,2};
#define REQUIRE(op) if (!(op)) { napi_throw_error(env,NULL,#op); goto failed; }
  REQUIRE(napi_get_cb_info(env,info,&count,args,NULL,NULL)==napi_ok && count==3);
  REQUIRE(napi_get_value_bigint_int64(env,args[0],&value,&exact)==napi_ok && exact && value==INT64_MIN);
  REQUIRE(napi_get_typedarray_info(env,args[1],&type,&length,&data,NULL,NULL)==napi_ok);
  REQUIRE(type==napi_uint8_array && length==2 && ((uint8_t*)data)[1]==255);
  REQUIRE(sqlite3_open_v2(":memory:",&db,SQLITE_OPEN_CREATE|SQLITE_OPEN_READWRITE|SQLITE_OPEN_MEMORY,NULL)==SQLITE_OK);
  REQUIRE(napi_create_external(env,db,NULL,NULL,&handle)==napi_ok);
  REQUIRE(napi_type_tag_object(env,handle,&tag)==napi_ok);
  REQUIRE(napi_check_object_type_tag(env,handle,&tag,&tagged)==napi_ok && tagged);
  REQUIRE(napi_get_value_external(env,handle,&pointer)==napi_ok && pointer==db);
  Call call = { env, args[2], 0 };
  REQUIRE(sqlite3_exec(db,"SELECT '水','',NULL UNION ALL SELECT 'not visited','',NULL",row,&call,NULL)==SQLITE_ABORT);
  REQUIRE(call.count==1 && sqlite3_exec(db,"SELECT 1",NULL,NULL,NULL)==SQLITE_OK);
  REQUIRE(sqlite3_close(db)==SQLITE_OK);
  db = NULL;
  REQUIRE(napi_create_string_utf8(env,sqlite3_libversion(),NAPI_AUTO_LENGTH,&version)==napi_ok);
  return version;
failed:
  if (db) sqlite3_close(db);
  return NULL;
}

NAPI_MODULE_INIT() {
  napi_value fn;
  if (napi_create_function(env,"probe",NAPI_AUTO_LENGTH,probe,NULL,&fn)!=napi_ok) return NULL;
  return fn;
}

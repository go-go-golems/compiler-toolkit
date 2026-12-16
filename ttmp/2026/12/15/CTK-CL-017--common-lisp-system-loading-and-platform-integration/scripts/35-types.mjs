import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { buildNodeAddon } from '@go-go-golems/ctk-run/native';

const dir = mkdtempSync('/tmp/ctk-ffi-types-');
try {
  const source = join(dir,'args.c');
  writeFileSync(source,`
#include <node_api.h>
#include <stdint.h>
#include <string.h>
static uint64_t shift(uint64_t n, int (*cb)(void *, uint64_t)) { return n; }
_Static_assert(_Generic(&shift, uint64_t (*)(uint64_t, int (*)(void *, uint64_t)):1, default:0), "signature");
static napi_value test(napi_env env, napi_callback_info info) {
  napi_value args[3], result, x, fn, self, ignored;
  size_t argc = 3, size;
  bool exact = false, pending = false;
  uint64_t n;
  char text[8];
  if (napi_get_cb_info(env,info,&argc,args,NULL,NULL)!=napi_ok || argc!=3 ||
      napi_get_value_bigint_uint64(env,args[0],&n,&exact)!=napi_ok || !exact ||
      napi_get_value_string_utf8(env,args[1],text,sizeof(text),&size)!=napi_ok || size!=3 ||
      !memchr(text,0,size) || napi_create_array_with_length(env,1,&result)!=napi_ok ||
      napi_create_bigint_uint64(env,n,&x)!=napi_ok || napi_set_element(env,result,0,x)!=napi_ok ||
      napi_get_undefined(env,&self)!=napi_ok ||
      napi_call_function(env,self,args[2],0,NULL,&ignored)!=napi_pending_exception ||
      napi_is_exception_pending(env,&pending)!=napi_ok || !pending ||
      napi_get_and_clear_last_exception(env,&fn)!=napi_ok) return NULL;
  return result;
}
NAPI_MODULE_INIT() {
  napi_value fn;
  if (napi_create_function(env,"test",NAPI_AUTO_LENGTH,test,NULL,&fn)!=napi_ok) return NULL;
  return fn;
}`);
  const probe = createRequire(import.meta.url)(buildNodeAddon(join(dir,'args.node'),['-std=c11',source]));
  const high = (1n << 64n) - 1n;
  assert.deepEqual(probe(high,'a\0b',()=>{ throw Error('callback'); }), [high]);
  console.log('Exact C11 signature and uint64, embedded NUL detection, array transfer and pending exception clearance OK');
} finally { rmSync(dir,{recursive:true}); }

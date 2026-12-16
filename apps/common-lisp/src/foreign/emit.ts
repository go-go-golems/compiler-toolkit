import { randomUUID } from 'node:crypto';
import { Callback, Handle, type Field, type Input, type Layout, type Output, type Scalar, type Signature } from './signature.ts';

function integer(type: Scalar) {
  if (!/^[iu](?:8|16|32|64)$/.test(type)) throw Error('unknown fixed-width integer ' + type);
  const bits = type.slice(1), signed = type[0] === 'i';
  const prefix = signed ? 'int' : 'uint';
  return { type: prefix + bits + '_t', wide: prefix + '64_t', signed, limits: prefix.toUpperCase() + bits };
}

function field(type: Field) {
  return type === 'strings' ? 'ctk_strings' : type === 'text' ? 'const char *' : integer(type).type;
}

function inputs(type: Input): string[] {
  if (type instanceof Handle) return [type.type + ' *'];
  if (type instanceof Callback)
    return ['int (*)(' + ['void *', ...type.fields.map(field)].join(', ') + ')', 'void *'];
  return type === 'bytes' ? ['const uint8_t *', 'size_t'] : [field(type)];
}

function output(type: Output) {
  if (type instanceof Handle) return type.type + ' *';
  return type === 'void' ? type : integer(type).type;
}

/** Compile-time check includes the callback prototype and every expanded
 * pointer/length pair. C's implicit integer conversions cannot hide ABI drift. */
function check(symbol: string, ret: string, args: string[]) {
  const prototype = ret + ' (*)(' + (args.join(', ') || 'void') + ')';
  return `_Static_assert(_Generic(&${symbol}, ${prototype}:1, default:0), "signature mismatch for ${symbol}");`;
}

function resource(handle: Handle, id: number) {
  // A separate, private type tag for each resource in the generated addon.
  const tag = randomUUID().replaceAll('-', '');
  return `${check(handle.dispose, 'void', [handle.type + ' *'])}
static const napi_type_tag ctk_tag_${id} = {
  UINT64_C(0x${tag.slice(0,16)}), UINT64_C(0x${tag.slice(16)})
};
static void ctk_drop_${id}(void *data) { ${handle.dispose}(data); }
static napi_value ctk_close_${id}(napi_env env, napi_callback_info info) {
  return ctk_close(env, info, &ctk_tag_${id});
}`;
}

function toJS(type: Field, value: string, out: string) {
  if (type === 'strings') return `ctk_vector(env, ${value}, &${out})`;
  if (type === 'text') return `ctk_string(env, ${value}, &${out})`;
  const fn = integer(type).signed ? 'int64' : 'uint64';
  return `napi_create_bigint_${fn}(env, ${value}, &${out}) == napi_ok`;
}

function visitor(type: Callback, symbol: string) {
  const parameters = type.fields.map((t, i) => field(t) + ' v' + i);
  const copy = type.fields.map((t, i) => toJS(t, 'v' + i, 'args[' + i + ']'));
  return `static int ${symbol}(${['void *data', ...parameters].join(', ')}) {
  ctk_visitor *cb = data;
  napi_env env = cb->env;
  napi_handle_scope scope;
  if (cb->failed || napi_open_handle_scope(env, &scope) != napi_ok) {
    cb->failed = true;
    return 1;
  }
  napi_value args[${parameters.length || 1}];
  bool ready = ${copy.join(' &&\n    ') || 'true'};
  return ctk_visit(cb, scope, ready, ${copy.length}, args);
}`;
}

function operation(layout: Layout, b: Signature, id: number) {
  const prototype = b.inputs.flatMap(inputs);
  const helpers: string[] = [], locals: string[] = [], conversions: string[] = [];
  const args: string[] = [], failures: string[] = [], release: string[] = [];
  function require(test: string, why: string) {
    conversions.push(`if (!(${test})) { ctk_failure(env, "${b.symbol}: ${why}"); goto done; }`);
  }
  b.inputs.forEach((type, i) => {
    const v = 'v' + i, arg = 'args[' + i + ']', label = 'argument ' + (i + 1);
    if (type instanceof Callback) {
      const symbol = `ctk_cb_${id}_${i}`;
      helpers.push(visitor(type, symbol));
      locals.push(`ctk_visitor ${v} = { env, ${arg}, false };`, `napi_valuetype kind_${i};`);
      require(`napi_typeof(env, ${arg}, &kind_${i}) == napi_ok && kind_${i} == napi_function`, label + ' requires a callback');
      args.push(symbol, '&' + v);
      failures.push(v + '.failed');
    } else if (type instanceof Handle) {
      const tag = layout.handles.indexOf(type);
      locals.push(`ctk_box *${v};`);
      require(`(${v} = ctk_borrow(env, ${arg}, &ctk_tag_${tag})) != NULL`, label + ' requires a live handle');
      args.push(v + '->value');
    } else if (type === 'bytes' || type === 'text') {
      locals.push(`ctk_copy ${v} = {0};`);
      require(`ctk_${type}(env, ${arg}, &${v})`, label + (type === 'text' ? ' requires NUL-free UTF-8' : ' requires octets'));
      if (type === 'bytes') args.push(v + '.data', v + '.count');
      else args.push('(const char *)' + v + '.data');
      release.push(`free(${v}.data);`);
    } else {
      const { wide, limits, signed, type: c } = integer(type);
      locals.push(`${wide} ${v};`);
      const read = signed ? `ctk_signed(env, ${arg}, ${limits}_MIN, ${limits}_MAX, &${v})`
        : `ctk_unsigned(env, ${arg}, ${limits}_MAX, &${v})`;
      require(read, label + ' outside ' + type);
      args.push(`(${c})${v}`);
    }
  });
  if (b.error) {
    prototype.push('const char **');
    locals.push('const char *error = NULL;');
    args.push('&error');
    failures.push('error != NULL');
  }
  const ret = output(b.output);
  const invoke = (ret === 'void' ? '' : ret + ' value = ') + b.symbol + '(' + args.join(', ') + ');';
  const body = [...locals, ...conversions, invoke];
  if (failures.length) {
    const message = (b.error ? 'error ? error : ' : '') + '"callback conversion failed"';
    body.push(`if (${failures.join(' || ')}) {`, `  ctk_failure(env, ${message});`);
    if (b.output instanceof Handle) body.push(`  if (value) ${b.output.dispose}(value);`);
    body.push('  goto done;', '}');
  }
  if (b.output instanceof Handle) {
    const tag = layout.handles.indexOf(b.output);
    body.push(`result = ctk_adopt(env, value, &ctk_tag_${tag}, ctk_drop_${tag});`);
  } else {
    const convert = b.output === 'void' ? 'napi_get_undefined(env, &result) == napi_ok' : toJS(b.output, 'value', 'result');
    body.push(`if (!(${convert})) result = ctk_failure(env, "cannot convert ${b.symbol} result");`);
  }
  if (conversions.length || failures.length) body.push('done:');
  body.push(...release, 'return result;');
  const argc = b.inputs.length;
  return [...helpers, check(b.symbol, ret, prototype),
    `static napi_value ctk_call_${id}(napi_env env, napi_callback_info info) {
  napi_value args[${argc + 1}], result = NULL;
  size_t argc = ${argc + 1};
  if (napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc != ${argc})
    return ctk_failure(env, "wrong argument count for ${b.symbol}");
  ${body.join('\n  ')}
}`].join('\n');
}

export function emit(layout: Layout, source: string) {
  const entries = [...layout.bindings.map((_, i) => 'ctk_call_' + i), ...layout.handles.map((_, i) => 'ctk_close_' + i)];
  const exports = entries.map((fn, i) => `if (napi_create_function(env, "${fn}", NAPI_AUTO_LENGTH, ${fn}, NULL, &fn) != napi_ok ||
      napi_set_element(env, methods, ${i}, fn) != napi_ok) return ctk_failure(env, "cannot export ${fn}");`);
  return ['#include "bridge.h"', source, ...layout.handles.map(resource),
    ...layout.bindings.map((b, i) => operation(layout, b, i)), `NAPI_MODULE_INIT() {
  napi_value methods, fn;
  if (napi_create_array_with_length(env, ${entries.length}, &methods) != napi_ok)
    return ctk_failure(env, "cannot create foreign method table");
  ${exports.join('\n  ')}
  return methods;
}`].join('\n\n');
}

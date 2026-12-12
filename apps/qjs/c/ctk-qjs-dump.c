/* ctk-qjs-dump.c — the build-time dump of a program's functions, compiled in quickjs.c's translation unit
   (quickjs/quickjs-qjs.c includes it after quickjs.c) so that it reads JSFunctionBytecode, a type quickjs.c keeps to
   itself. Given the value JS_ReadObject made of a program's bytecode, it prints every function (the top level, then
   depth first the functions in each constant pool) as one JSON object per line: the header fields the interpreter
   reads and the bytecode as it is in memory in this runtime, its atoms relocated (CTK-JS-020 design-doc/01 §2.8,
   §6.1). src/bytecode.ts decodes it. */

static void ctk_dump_str(FILE *out, const char *s)
{
    fputc('"', out);
    for (; s && *s; s++) {
        unsigned char c = (unsigned char)*s;
        if (c == '"' || c == '\\')
            fprintf(out, "\\%c", c);
        else if (c < 0x20)
            fprintf(out, "\\u%04x", c);
        else
            fputc(c, out);
    }
    fputc('"', out);
}

static int ctk_dump_fn(JSContext *ctx, JSFunctionBytecode *b, int parent, int *next, FILE *out)
{
    int id = (*next)++, i;
    const char *name = JS_AtomToCString(ctx, b->func_name);
    fprintf(out, "{\"id\":%d,\"parent\":%d,\"name\":", id, parent);
    ctk_dump_str(out, name ? name : "");
    JS_FreeCString(ctx, name);
    fprintf(out, ",\"func_kind\":%d,\"js_mode\":%d,\"arg_count\":%d,\"var_count\":%d,\"defined_arg_count\":%d,"
            "\"stack_size\":%d,\"var_ref_count\":%d,\"closure_var_count\":%d,\"cpool_count\":%d,"
            "\"byte_code_len\":%d,\"captured\":[",
            b->func_kind, b->js_mode, b->arg_count, b->var_count, b->defined_arg_count, b->stack_size,
            b->var_ref_count, b->closure_var_count, b->cpool_count, b->byte_code_len);
    for (i = 0; i < b->arg_count + b->var_count; i++)
        fprintf(out, "%s%d", i ? "," : "", b->vardefs ? b->vardefs[i].is_captured : 0);
    fprintf(out, "],\"code\":\"");
    for (i = 0; i < b->byte_code_len; i++)
        fprintf(out, "%02x", b->byte_code_buf[i]);
    fprintf(out, "\"}\n");
    for (i = 0; i < b->cpool_count; i++) {
        JSValue v = b->cpool[i];
        if (JS_VALUE_GET_TAG(v) == JS_TAG_FUNCTION_BYTECODE)
            ctk_dump_fn(ctx, (JSFunctionBytecode *)JS_VALUE_GET_PTR(v), id, next, out);
    }
    return 0;
}

/* the functions of `obj` (a script's or a module's bytecode, as JS_ReadObject returns it) to `out`; -1 for anything
   else */
int ctk_qjs_dump(JSContext *ctx, JSValueConst obj, FILE *out)
{
    int next = 0;
    if (JS_VALUE_GET_TAG(obj) == JS_TAG_FUNCTION_BYTECODE)
        return ctk_dump_fn(ctx, (JSFunctionBytecode *)JS_VALUE_GET_PTR(obj), -1, &next, out);
    if (JS_VALUE_GET_TAG(obj) == JS_TAG_MODULE) {
        JSModuleDef *m = JS_VALUE_GET_PTR(obj);
        if (JS_VALUE_GET_TAG(m->func_obj) == JS_TAG_FUNCTION_BYTECODE)
            return ctk_dump_fn(ctx, (JSFunctionBytecode *)JS_VALUE_GET_PTR(m->func_obj), -1, &next, out);
    }
    return -1;
}

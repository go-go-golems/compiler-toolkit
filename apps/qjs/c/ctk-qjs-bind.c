/* ctk-qjs-bind.c — binding compiled code to a function's bytecode (CTK-JS-020 design-doc/01 §7.1), in quickjs.c's
   translation unit (quickjs/quickjs-qjs.c includes it after quickjs.c). The patch calls ctk_bind wherever QuickJS makes
   a JSFunctionBytecode: read from bytecode (JS_ReadFunctionTag) and compiled from source (js_create_function).

   Binding is by content: a function runs its stub exactly when its bytecode bytes and the header fields the
   interpreter reads equal an image's, the image the stub was specialized on. Anything else (a function compiled at run
   time from another string, a runtime that interned atoms in another order) is interpreted: never a wrong result. A
   bound function's byte_code_buf moves to the image's copy of the same bytes, so that program counters the compiled
   code stores (sf->cur_pc, pointers into the image) and offsets QuickJS computes from byte_code_buf (backtraces)
   agree; QuickJS never writes bytecode. */

/* FNV-1a over the bytecode (src/images.ts computes the same) */
static uint32_t ctk_hash(const uint8_t *p, uint32_t n)
{
    uint32_t h = 2166136261u;
    while (n--)
        h = (h ^ *p++) * 16777619u;
    return h;
}

/* how many functions were bound to compiled code, and how many were looked up (qjs-main's CTK_QJS_STATS) */
uint32_t ctk_bound, ctk_looked_up;

static void ctk_bind(JSFunctionBytecode *b)
{
    uint32_t h, lo = 0, hi = ctk_image_count;
    if (!ctk_image_count || b->func_kind != JS_FUNC_NORMAL || b->read_only_bytecode)
        return;
    ctk_looked_up++;
    h = ctk_hash(b->byte_code_buf, b->byte_code_len);
    while (lo < hi) {                       /* the first image whose hash is not below h */
        uint32_t mid = (lo + hi) / 2;
        if (ctk_images[mid]->hash < h)
            lo = mid + 1;
        else
            hi = mid;
    }
    for (; lo < ctk_image_count && ctk_images[lo]->hash == h; lo++) {
        const CtkImage *img = ctk_images[lo];
        if (img->byte_code_len == (uint32_t)b->byte_code_len && img->arg_count == b->arg_count &&
            img->var_count == b->var_count && img->stack_size == b->stack_size &&
            img->var_ref_count == b->var_ref_count && img->func_kind == b->func_kind &&
            img->js_mode == b->js_mode && memcmp(img->code, b->byte_code_buf, b->byte_code_len) == 0) {
            b->byte_code_buf = (uint8_t *)img->code;
            b->ctk_code = img->stub;
            ctk_bound++;
            return;
        }
    }
}

/* The table ABI emitted by LLVM 18 for Wasm SjLj. wasi-libc supplies
 * __wasm_longjmp, which passes the original buffer and value to the catch.
 * The generated catch reads the cookie from the buffer's first word.
 */
#include <stdint.h>
#include <stdlib.h>

typedef struct {
    uint32_t cookie;
    uint32_t label;
} SetjmpEntry;

static uint32_t next_cookie;
static uint32_t temp_ret0;

void setTempRet0(uint32_t value) {
    temp_ret0 = value;
}

uint32_t getTempRet0(void) {
    return temp_ret0;
}

SetjmpEntry *saveSetjmp(uint32_t *env, uint32_t label, SetjmpEntry *table, uint32_t capacity) {
    uint32_t slot = 0;
    while (slot < capacity && table[slot].cookie != 0)
        ++slot;
    if (slot == capacity) {
        if (capacity > (SIZE_MAX / sizeof(*table) - 1) / 2)
            abort();
        capacity *= 2;
        table = realloc(table, (capacity + 1) * sizeof(*table));
        if (!table)
            abort();
    }
    if (++next_cookie == 0)
        abort();
    *env = next_cookie;
    table[slot] = (SetjmpEntry){next_cookie, label};
    table[slot + 1].cookie = 0;
    setTempRet0(capacity);
    return table;
}

uint32_t testSetjmp(uint32_t cookie, const SetjmpEntry *table, uint32_t capacity) {
    for (uint32_t slot = 0; slot < capacity && table[slot].cookie != 0; ++slot)
        if (table[slot].cookie == cookie)
            return table[slot].label;
    return 0;
}

/* repl-none.c — qjs.c's interactive mode runs repl.js compiled to bytecode by a native qjsc (the Makefile's repl.c).
   The runs here always name a script, so the REPL is left out: an empty bytecode that JS_ReadObject refuses. */
#include <stdint.h>
const uint8_t qjsc_repl[1] = {0};
const uint32_t qjsc_repl_size = 0;

/* emscripten/console.h — the shim (see ../emscripten.h): emscripten_out/emscripten_outf print a line to stdout */
#ifndef __CTK_EMSCRIPTEN_CONSOLE_SHIM_H
#define __CTK_EMSCRIPTEN_CONSOLE_SHIM_H
#include <stdarg.h>
#include <stdio.h>
static inline void emscripten_out(const char *s) { puts(s); }
static inline void emscripten_outf(const char *fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  vprintf(fmt, ap);
  va_end(ap);
  putchar('\n');
}
#endif

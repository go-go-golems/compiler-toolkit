/* nothrow.h — LUA_USER_H for builds of Lua that cannot have setjmp: clang --target=wasm32 has no setjmp without
   WebAssembly's exception handling, which apps/wasm does not implement ("__builtin_setjmp is not supported for the
   current target"). A Lua error then aborts the program instead of unwinding to its pcall, so such a build runs only
   error-free scripts: the reference build of the program lua-nothrow (hello and the benchmark scripts) and the timing
   (CTK-011 scripts/55-native-perf.sh). ctk-c builds it too, for a comparison with the same source; the program lua
   keeps Lua's setjmp and runs the test suite. */
#include <stdlib.h>
#define LUAI_THROW(L, c) abort()
#define LUAI_TRY(L, c, a) \
  if (1) { a }
#define luai_jmpbuf int

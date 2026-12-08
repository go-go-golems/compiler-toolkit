/* nothrow.h — LUA_USER_H for lua-nothrow, the timing build shared by the compilers.
   A Lua error aborts, so this build runs error-free scripts only.
   The regular lua build uses setjmp to unwind to pcall and runs the test suite. */
#include <stdlib.h>
#define LUAI_THROW(L, c) abort()
#define LUAI_TRY(L, c, a) \
  if (1) { a }
#define luai_jmpbuf int

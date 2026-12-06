/* fenv.h — ctk-c's C library: WebAssembly's floating point rounds to nearest and raises no exception flags, so the one
   rounding mode is FE_TONEAREST and no exception is ever set (libc/src/fenv.c), as in wasi-libc */
#ifndef __CTK_FENV_H
#define __CTK_FENV_H
typedef unsigned short fexcept_t;
typedef struct { unsigned __round; } fenv_t;
#define FE_ALL_EXCEPT 0
#define FE_TONEAREST 0
#define FE_DFL_ENV ((const fenv_t *)-1)
int feclearexcept(int excepts);
int fegetexceptflag(fexcept_t *flag, int excepts);
int feraiseexcept(int excepts);
int fesetexceptflag(const fexcept_t *flag, int excepts);
int fetestexcept(int excepts);
int fegetround(void);
int fesetround(int round);
int fegetenv(fenv_t *env);
int feholdexcept(fenv_t *env);
int fesetenv(const fenv_t *env);
int feupdateenv(const fenv_t *env);
#endif

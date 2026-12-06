/* fenv.c — the floating-point environment of WebAssembly: round to nearest, no exception flags (CTK-011: QuickJS
   includes fenv.h). Asking for another rounding mode fails (nonzero); the exception calls succeed with nothing to do. */
#include <fenv.h>

int feclearexcept(int excepts) { return excepts & ~FE_ALL_EXCEPT; }
int fegetexceptflag(fexcept_t *flag, int excepts) {
  (void)excepts;
  *flag = 0;
  return 0;
}
int feraiseexcept(int excepts) { return excepts & ~FE_ALL_EXCEPT; }
int fesetexceptflag(const fexcept_t *flag, int excepts) {
  (void)flag;
  return excepts & ~FE_ALL_EXCEPT;
}
int fetestexcept(int excepts) {
  (void)excepts;
  return 0;
}
int fegetround(void) { return FE_TONEAREST; }
int fesetround(int round) { return round != FE_TONEAREST; }
int fegetenv(fenv_t *env) {
  env->__round = FE_TONEAREST;
  return 0;
}
int feholdexcept(fenv_t *env) { return fegetenv(env); }
int fesetenv(const fenv_t *env) { return env != FE_DFL_ENV && env->__round != FE_TONEAREST; }
int feupdateenv(const fenv_t *env) { return fesetenv(env); }

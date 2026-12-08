/* corpus-only shim (scripts/04-c-testsuite.ts): prototypes */
#ifndef SHIM_MATH_H
#define SHIM_MATH_H
double sqrt(double x);
double fabs(double x);
double floor(double x);
double ceil(double x);
double pow(double x, double y);
double sin(double x);
double cos(double x);
#define HUGE_VAL __builtin_huge_val()
#define INFINITY __builtin_inff()
#define NAN __builtin_nanf("")
#endif

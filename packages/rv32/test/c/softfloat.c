// softfloat.c — links libgcc's soft-float double routines (and the 64-bit integer ones) into an image, so that the
// tests can call each one directly with chosen operands.
#include "rt.h"
extern char __adddf3, __subdf3, __muldf3, __divdf3, __negdf2, __eqdf2, __nedf2, __ltdf2, __ledf2, __gtdf2, __gedf2,
  __unorddf2, __fixdfsi, __fixunsdfsi, __floatsidf, __floatunsidf, __extendsfdf2, __truncdfsf2, __fixdfdi,
  __fixunsdfdi, __floatdidf, __floatundidf, __divdi3, __udivdi3, __moddi3, __umoddi3;
void *volatile keep[] = { &__adddf3, &__subdf3, &__muldf3, &__divdf3, &__negdf2, &__eqdf2, &__nedf2, &__ltdf2, &__ledf2,
  &__gtdf2, &__gedf2, &__unorddf2, &__fixdfsi, &__fixunsdfsi, &__floatsidf, &__floatunsidf, &__extendsfdf2,
  &__truncdfsf2, &__fixdfdi, &__fixunsdfdi, &__floatdidf, &__floatundidf, &__divdi3, &__udivdi3, &__moddi3, &__umoddi3 };
int main(void) { return (int)(uintptr_t)keep[0]; }

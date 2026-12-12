/* CTK-045: a main for the debug drivers (02, 03): the toy with sum and negsum. */
#include "../../../../../../../apps/c/test/specialize/toy.c"
int main(void) { return sum(10) == 45 && negsum(10) == -45 ? 0 : 1; }

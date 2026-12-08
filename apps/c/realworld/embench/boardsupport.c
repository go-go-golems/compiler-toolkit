/* boardsupport.c — Embench's board layer for ctk-c's WASI commands, written for CTK-011 (not taken from Embench):
   nothing to initialise, and the triggers that would start and stop a hardware timer do nothing. A benchmark's result
   is its exit code (support/main.c returns !verify_benchmark (result)). */
#include "support.h"

void initialise_board(void) {}
void __attribute__((noinline)) start_trigger(void) {}
void __attribute__((noinline)) stop_trigger(void) {}

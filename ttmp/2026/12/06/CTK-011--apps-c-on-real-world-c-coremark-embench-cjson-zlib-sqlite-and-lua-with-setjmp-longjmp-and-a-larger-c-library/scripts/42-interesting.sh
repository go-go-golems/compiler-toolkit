#!/bin/bash
# 42-interesting.sh — cvise's interestingness test for a Csmith finding (43-reduce.sh runs cvise with it). cvise runs
# it in a scratch directory that holds the candidate file; it exits 0 when the candidate is still interesting:
#
#   1. it is a valid C program for gcc and clang: both compile it with -Wall -Wextra and print no warning that signals
#      undefined behaviour (uninitialized values, a missing return, pointer/integer mix-ups, implicit declarations,
#      unsequenced side effects, out-of-bounds indices, signed overflow in constant expressions, …; not -Woverflow on
#      a conversion to an unsigned type, which is defined and which every Csmith program has);
#   2. it is free of undefined behaviour as far as the sanitizers see: gcc -O0 with -fsanitize=undefined,address and clang
#      -O0 with -fsanitize=memory (uninitialized reads) run clean, and gcc -O0 and -O2 print the same, and so does clang
#      --target=wasm32 with ctk-c's C library (ILP32, as ctk-c: no difference that comes from long's size);
#   3. and ctk-c's output differs from that (FUZZ_KIND=wrong, the default): ctk-c at -O$FUZZ_OPT on $FUZZ_ENGINE (interp,
#      native or rv32emu) compiles it and prints something else or exits otherwise; or ctk-c fails as recorded
#      (FUZZ_KIND=crash: its error output matches the regular expression $FUZZ_MATCH).
#
# Environment: FUZZ_FILE (the file's name, default prog.c), FUZZ_OPT (0|1), FUZZ_ENGINE, FUZZ_KIND, FUZZ_MATCH.
set -u
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../../../.." && pwd)
tp=${CTK_THIRD_PARTY:-$(cd "$repo/.." && pwd)/_third_party}
rt="$tp/csmith-runtime/x/usr/include/csmith"
f=${FUZZ_FILE:-prog.c}
opt=${FUZZ_OPT:-1}
engine=${FUZZ_ENGINE:-interp}
kind=${FUZZ_KIND:-wrong}
t=10
clang=${CLANG:-clang}

# 1. warnings that signal undefined behaviour
ub='uninitiali[sz]ed|control reaches end|no return statement|should return a value|does not return|return type defaults|type defaults to|type specifier missing|incompatible|from pointer|to pointer|pointer from integer|integer from pointer|without a cast|comparison between pointer and integer|ordered comparison|implicit declaration|implicitly declaring|too few arguments|too many arguments|excess elements|array subscript|array index|is past the end|out of bounds|division by zero|division is undefined|integer overflow|overflow in expression|shift count|shift by|left shift|unsequenced|may be undefined|sequence point|address of (local|stack)|returns address|declaration does not declare|useless type name|conflicting types|redefinition|undefined behavio'
gcc -c -O1 -Wall -Wextra -Wuninitialized -Wmaybe-uninitialized -I"$rt" "$f" -o /dev/null >gcc.txt 2>&1 || exit 1
grep -Eqi "$ub" gcc.txt && exit 1
"$clang" -c -O0 -Wall -Wextra -Wuninitialized -Wsometimes-uninitialized -Wconditional-uninitialized -I"$rt" "$f" -o /dev/null >clang.txt 2>&1 || exit 1
grep -Eqi "$ub" clang.txt && exit 1

# 2. the sanitizers, and gcc -O0 against -O2
gcc -O0 -w -fsanitize=undefined,address -fno-sanitize-recover=all -I"$rt" "$f" -o san >/dev/null 2>&1 || exit 1
# storing the address of a local in a global is legal (gcc -Wdangling-pointer warns, every larger Csmith program does
# it); using it after the function returned is not, and ASan finds that
ASAN_OPTIONS=detect_stack_use_after_return=1 timeout $t ./san 1 >san.out 2>san.err || exit 1
grep -q 'runtime error\|Sanitizer' san.err && exit 1
"$clang" -O0 -w -fsanitize=memory -I"$rt" "$f" -o msan >/dev/null 2>&1 || exit 1
timeout $t ./msan 1 >msan.out 2>msan.err || exit 1
gcc -O2 -w -I"$rt" "$f" -o o2 >/dev/null 2>&1 || exit 1
timeout $t ./o2 1 >o2.out 2>/dev/null || exit 1
cmp -s san.out o2.out || exit 1
cmp -s san.out msan.out || exit 1
# the same on ILP32: clang --target=wasm32 with ctk-c's C library (a difference that comes from long's size is no bug)
timeout 300 node --conditions=ctk-source --stack-size=4000 "$here/40-csmith.ts" --clang-ref "$f" >clang.out 2>/dev/null || exit 1
cmp -s san.out clang.out || exit 1

# 3. ctk-c
timeout 120 node --conditions=ctk-source --stack-size=4000 "$here/40-csmith.ts" --one "$f" --opt "$opt" --engine "$engine" >ctk.out 2>ctk.err
code=$?
if [ "$kind" = crash ]; then
  grep -Eq "${FUZZ_MATCH:?FUZZ_MATCH is the error to keep}" ctk.err ctk.out && exit 0
  exit 1
fi
[ $code -eq 3 ] && exit 1 # ctk-c refused or crashed: another problem
[ $code -eq 124 ] && exit 1 # timed out
[ $code -ne 0 ] && exit 0
cmp -s ctk.out san.out && exit 1
exit 0

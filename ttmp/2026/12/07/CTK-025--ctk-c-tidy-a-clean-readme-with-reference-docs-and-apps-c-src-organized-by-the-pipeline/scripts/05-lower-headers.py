# 05-lower-headers.py — CTK-025's split: the header comments of lower/'s new modules, and lower.ts's map, written
# over 03-split-class.ts's placeholders. Run once, right after the split: python3 05-lower-headers.py apps/c/src/lower
import re, sys, os
d = sys.argv[1]  # the lower/ directory

H = {
'layout.ts': """// layout.ts — how a lowered program is laid out, and how its values are typed: the static data's base and the stack's
// size, the module's globals by index (the stack pointer, the heap's base, the five of setjmp and longjmp), the words of
// a jmp_buf (libc/overlay/include/setjmp.h); the mid type and the Wasm type of a C type (`wt`, `vt`); the bits of a
// float constant. Every module of the lowering reads it; so do the API (DATA_BASE) and the setjmp tests (G_JTOK).""",
'program.ts': """// program.ts — ProgramLower, the lowering of a whole program: which functions and globals are reachable from the
// entry points; the function indices, the type section, imports and exports, the function table; the static data (the
// strings and globals laid out from DATA_BASE, their initializers written as bytes, an address as its object's, and
// the data segments) and the stack; and the module description of the result. Each reachable function is lowered by a
// FuncLower (function.ts). The whole-program analysis of which functions may unwind a longjmp is in sjlj.ts.""",
'function.ts': """// function.ts — FuncLower, the lowering of one C function to one mid function. This file holds the class itself: its
// state (the builder, mid's SsaBuilder, the frame, the targets of break, continue and goto, the setjmp state), the
// helpers every part of the lowering uses (ops at a source position, ptr and integer conversions, constants,
// globals), variables (SSA values, through the SsaBuilder) and the frame (stack slots, made in the entry block), blocks
// and edges, and the function itself (`run`, `body`) with its last steps: straight-line blocks merged (`straighten`)
// and the blocks put in reverse postorder (`orderBlocks`).
//
// Its other methods are in the modules beside it, each an object of methods attached to the class at the end of this
// file (they import the class only as a type: there is no import cycle at run time):
//
//   memory.ts    lvalues, loads and stores, bit-fields, copies
//   expr.ts      conversions and expressions
//   builtins.ts  the builtins sema leaves to the lowering
//   stmt.ts      statements and local initializers
//   sjlj.ts      setjmp and longjmp""",
'memory.ts': """// memory.ts — FuncLower's lvalues and memory (a part of the FuncLower class, attached in function.ts). An lvalue
// (`LV`) is described, not generated, until it is used: an SSA variable, or memory at a base value plus a constant
// offset (with a bit-field's position), so that `p->a.b[3]` is one load with an offset when the index is constant.
// Loads and stores carry their facts (`volatile`); a store into a bit-field is a read-modify-write; an aggregate is
// copied (`copy`).""",
'expr.ts': """// expr.ts — FuncLower's expressions (a part of the FuncLower class, attached in function.ts): each typed expression
// to a mid value of its C type's mid type (`gen`), or for its effects only (`genVoid`). Conversions between C types,
// conditions as branches (`condBranch`), arithmetic with its facts (`nsw`, `inbounds`, `exact`), pointer arithmetic,
// complex arithmetic (`cplx`), assignment and compound assignment, `++` and `--`, calls with the ABI's struct
// arguments, sret results and variadic buffer (and the unwind test after a call that may unwind, sjlj.ts), and
// va_arg.""",
'builtins.ts': """// builtins.ts — FuncLower's builtins (a part of the FuncLower class, attached in function.ts): the `builtin` nodes
// sema leaves to the lowering, as mid ops or short sequences: math with a mid op (sqrt, fabs, floor, copysign, fmin,
// …), bit counts and byte swaps, floating-point classification and quiet comparisons, alloca and
// __builtin_frame_address, trap, memcpy, memmove and memset, GCC's __sync operations (one thread: a load, the
// operation, a store), and setjmp and longjmp (whose lowering is in sjlj.ts).""",
'stmt.ts': """// stmt.ts — FuncLower's statements (a part of the FuncLower class, attached in function.ts): each statement to
// blocks and jumps. Blocks give back the stack of the variable length arrays declared in them; `if`; loops, rotated
// (the test at the bottom, a copy of it guarding the entry); `switch`, a mid `switch` when dense and compares when
// sparse (`dispatch`); `break`, `continue` and `goto` (a label is a block); `return`; declarations, with a local's
// initializer stored item by item and zero where the items do not cover it. `vlaScopes` refuses a goto or case label
// that would enter a variable length array's scope.""",
'sjlj.ts': """// sjlj.ts — setjmp and longjmp (CTK-011; design: CTK-015's design doc §4.6): methods of FuncLower and of ProgramLower,
// attached in function.ts and program.ts. WebAssembly cannot leave several frames at once, so a longjmp unwinds by
// returning: `__builtin_longjmp(env, v)` (the library's longjmp) stores the target in globals and sets $jtok, the
// target activation's token, which is never 0; every call to a function that may unwind is followed by
// `br $jtok, pad, cont`, and the function's pad returns (giving its frame back), or, in the function whose activation
// the token names, lands: the setjmp's value is set, the stack pointer is restored, and a `switch` on the site jumps to
// the block where the setjmp's statement continues, which takes the setjmp's value as a parameter. Which functions may
// unwind is decided over the whole program (`unwindAnalysis`), so a program that never calls longjmp compiles as if
// none of this existed.""",
}
for f, h in H.items():
    p = os.path.join(d, f)
    s = open(p).read()
    s, n = re.subn(r"^// " + re.escape(f) + r" — TODO: what it holds and how it connects\n", h + "\n", s)
    assert n == 1, f
    open(p, 'w').write(s)

# section rules that only repeat their file's topic
for f, rule in [('sjlj.ts', 'setjmp and longjmp'), ('memory.ts', 'lvalues'), ('memory.ts', 'functions')]:
    p = os.path.join(d, f)
    s = open(p).read()
    old = re.compile(r"^ *// -{66} " + re.escape(rule) + r"\n", re.M)
    s, n = old.subn("", s)
    assert n == 1, (f, rule)
    open(p, 'w').write(s)

# lower.ts: the setjmp paragraph moved to sjlj.ts; a map of the directory
p = os.path.join(d, 'lower.ts')
s = open(p).read()
a = s.index("// setjmp and longjmp (CTK-011;")
b = s.index("\n\n", a)
s = s[:a] + """// setjmp and longjmp: a longjmp unwinds by returning through the frames in between (sjlj.ts).
//
// This file is the entry point (`lower`), its options and its result. The work is two classes, ProgramLower (the
// program) and FuncLower (one function), whose methods call each other through `this`; they are split by concern
// into the modules beside it, each module of methods attached to its class in the class's own file:
//
//   layout.ts    the module's layout (static data, stack, globals, a jmp_buf) and the mid type of a C type
//   program.ts   ProgramLower: reachability, indices, types, the table, imports, exports, static data
//   function.ts  FuncLower: its state, the helpers, variables and the frame, blocks and edges, the function's body
//   memory.ts    lvalues, loads and stores, bit-fields, copies
//   expr.ts      conversions and expressions: arithmetic, complex values, assignment, calls, va_arg
//   builtins.ts  the builtins sema leaves to the lowering
//   stmt.ts      statements and local initializers
//   sjlj.ts      setjmp and longjmp: which functions may unwind, the pads, the setjmp sites""" + s[b:]
open(p, 'w').write(s)

# CTK-045: the last pass over design-doc/01 and log/01 before the PR: statements checked against the code, the recorded
# sources/ and the gate, and corrected. Usage: python3 12-….py TICKET_DIR
import sys
T = sys.argv[1]
p = T + '/design-doc/01-specializing-an-interpreter-in-mid.md'
s = open(p).read()
def rep(a, b):
    global s
    assert s.count(a) == 1, (s.count(a), a[:90])
    s = s.replace(a, b)

rep("LastUpdated: 2026-12-12T00:30:00-05:00", "LastUpdated: 2026-12-12T00:20:00-05:00")
rep("""even if the address escapes (into a frame record, say). The pass keeps them as SSA values. |""",
"""even if the address escapes. The pass keeps them as SSA values. Storing that address itself to memory is still refused (R6, section 9.6). |""")
rep("""| `data` | The module's data segments (`WasmModule['data']`)""", """| `data` | The module's data segments (`WasmModule['datas']`)""")
rep("""`SpecializeReport` lists, per specialized call, the contexts (key values) reached, the nodes created, the emitted
blocks of each context, the abstract state at each context's entry, and the facts the pass attached. The per-copy
check (section 6) reads it.""",
"""`SpecializeReport` has two lists. `refused` names each call left alone (caller, callee, reason). `specialized` has, per
call, the key values reached (`keys`), the leaders, the nodes (each with its key, entry state and emitted block), the
`refine` values made, the regions, and the number of materializations. The per-copy check (section 6) reads it.""")
rep("""interface ValueFacts {
  range?: { lo: bigint; hi: bigint };        // signed bounds of an i32 or i64 value
""", """interface ValueFacts {
  range?: { lo: bigint; hi: bigint };        // signed bounds of an i32 or i64 value
  from?: { cond: Value; edge: number };      // the branch condition and edge it came from, for section 6.3
""")
rep("""The toy interpreter has eight opcodes, an operand stack `stack[16]` with index `sp`, and three locals:""",
"""The toy interpreter has an operand stack `stack[16]` with index `sp`, and three locals. This is the explainer's version,
with eight opcodes; the file in the repository (`apps/c/test/specialize/toy.c`) later gained a ninth opcode (`NEG`), a
helper function and a loop that clears the stack, for sections 3.4 and 3.7:""")
rep("""`i = 1`, up to `split` copies of the loop: an accidental unrolling. The leaders are found by a first run of phase 1
with splitting off, which gives the graph of key values.""",
"""`i = 1`, up to `split` copies of the loop: an accidental unrolling. The leaders are found by a first run of phase 1
that joins at every marker (and still splits inside a key value), which gives the graph of key values.""")
rep("- *Orders.* If the condition is a signed or unsigned comparison of two `i32` values", "- *Orders.* If the condition is a signed comparison of two `i32` values")
rep("the state the edge carries. Shapes do not change, so phase 1 ignores orders.", "the state the edge carries. Shapes do not change, so phase 1 ignores orders. Unsigned comparisons attach no fact yet.")
rep("When the pass emits a branch on a `dyn` condition, each successor edge knows one more thing. Two kinds are used:", "When the pass emits a branch on a `dyn` condition, each successor edge knows one more thing. Three kinds are used:")
rep("""needs a home slot for the region for the whole function (section 9.6, R6). Every materialization""", """needs a home slot for the region for the whole function (section 9.6, R6). Only the entries the state knows are written
and read back: bytes of the region the callee writes for the first time stay unknown, and a later load of them refuses
the specialization rather than reading a wrong value. Every materialization""")
rep("""What remains of `i = i + 1` is one 32-bit add after gvn and simplify. The tag tests""", """The block listing is a sketch of the path, not compiler output (that is in `sources/02-tagged-ir-3-optimized.txt`). What
remains of `i = i + 1` is an `i64.add` and an `i32.wrap_i64`; mid does not narrow the pair to one 32-bit add. The tag
tests""")
rep("""`sum(n)` for `n` up to 92 681 stays in integers; above, `s` overflows into floats, so the slow path is exercised and
checked too.""", """`sum(n)` for `n` up to 65 536 stays in integers (65 535 · 65 536 / 2 = 2 147 450 880); above, `s` overflows into floats,
so the slow path is exercised by the native runs (`n` = 65 537 and 100 000).""")
rep("""the product of a boundary set per `dyn` slot (`0, 1, -1, 2, MIN, MIN+1, MAX, MAX-1` for `i32`, the tags `0, 1, 7` for
a tag slot) when the product has at most 4 096 states, then 256 random states.""", """the product of a boundary set per `dyn` slot (values around 0, MIN and MAX of its type; tags get no set of their own)
when the product has at most 4 096 states, then 256 random states.""")
rep("""An SMT check is a later, optional tool:""", """*What the check does not cover.* A direct call of a function in the module is run on both sides and compared. A call of an
import, or a `call_indirect`, cannot run inside the check: both sides stop there with the same error, which counts as
agreement, so whatever follows such a call in that copy is not compared. The toys have neither; QuickJS has both.

An SMT check is a later, optional tool:""")
rep("Each fact the optimizer used to delete a check (section 4.3's `onFact` reports) is validated twice:", "Each range fact on a `refine` can be validated in two ways. The spike's tests use the first on both toys:")
rep("""a test of the fact that branches to `unreachable` when it fails. The test programs run that copy on mid's
  interpreter and natively; a fact that fails at run time traps.""", """a test of the fact that branches to `unreachable` when it fails, so a false fact traps. So far only a unit test
  (`packages/mid/test/values.test.ts`) uses it; the toys have not been run with it.""")
rep("- `OptOptions` gains `onFact`. `simplify` folds more; no existing fold changes.", """- `OptOptions` gains `onFact`, `InlineOptions` gains `callers`. `simplify`'s new folds fire only where a fact exists.
- `removeRedundantParams` now also merges two block parameters that every edge gives the same value. This applies to every
  program, not only specialized ones, and is the reason the gate ran the C corpora and real-world programs (section 10).""")

a = s.index("ctk-c compiles `apps/c/test/specialize/toy.c`; `specializeMid` replaces")
b = s.index("### 9.2 Step 2: the tagged toy and the facts")
s = s[:a] + """ctk-c compiles `apps/c/test/specialize/toy.c`; `specializeMid` replaces the call in `sum` (85 nodes, 19 key values,
one leader: pc 4; 62 nodes before the toy gained its stack-clearing loop). mid's optimizer leaves the explainer's SSA.
The pass made two refines on the `i < n` edge; the one of `n` was unused and is gone:

```text
fn sum(%0) {
  entry:
    %14 = i32.const 0
    jump run.loop4.k4.n34(%14, %14)
  run.loop4.k4.n34:                  ; pc 4, the loop header: i, s
    %7 = arg
    %10 = arg
    %19 = i32.lt_s %7, %0
    br %19, run.case13.k7.n144.e1(), entry.spec()
  entry.spec:
    ret %10
  run.case13.k7.n144.e1:             ; the edge of JZ at pc 7 where i < n
    %20 = refine %7                  ; fact: range [MIN, MAX-1]
    %22 = i32.add %10, %20, nsw=true
    %23 = i32.const 1
    %24 = i32.add %20, %23, nsw=true
    jump run.loop4.k4.n34(%24, %22)
}
```

`legalizeMid` replaces the refine by `%7`. `negsum`, the same loop followed by `NEG`, takes 88 nodes and 20 key values,
with one materialization: 16 stores, the call of `neg_at`, one load. Both run with the interpreter's outputs on mid's
interpreter (the test) and natively, hosted on wasi-libc (`scripts/04-native-and-callgrind.sh`). All copies pass the
per-copy check: 19 for `sum` (29 984 states) and 20 for `negsum` (30 240 states). The check can fail: the test turns one
add of the specialized code into a subtraction, and the check names the copy. The IR before, right after and at the end
is in `sources/02-*`, the check's output in `sources/03-*`; `scripts/06-record-ir-and-checks.sh` regenerates them.

""" + s[b:]
rep("two refines on the edge, the tag test of `s`,", "a refine of `i` on the edge, the tag test of `s`,")
rep("""The toy's 4 instructions are the compare, the branch and two adds with the back jump folded in. The tagged toy's 19
are the remaining tests (two tag tests, the overflow test of `s + i`), the 64-bit arithmetic of the overflow test,
and the moves of five loop values. These are counts""", """The optimized IR of the toy's loop has a compare, a branch and two adds, which matches 4 instructions. The tagged toy's
loop has two tag tests, the compare, the overflow test of `s + i` with its 64-bit arithmetic, and four loop values; the
19 were counted, not attributed instruction by instruction. These are counts, not times, and they are counts""")
rep("**Go, for the integer subset, with three pieces of work first.** The mechanism", "**Go, for the integer subset.** Three things come first: bytecode as static data (item 1), no private address stored to\nmemory (item 2), and tags the pass can follow (item 3). The mechanism")
rep("terminates by construction, checks every copy, and the facts", "terminates by construction, passed the per-copy check on every copy, and the facts")
rep("CTK-JS-020's guide (§5.7, on its branch) lists what it needs from this pass. Where each stands after this ticket:", """CTK-JS-020's guide (§5.7, on its branch) lists what it needs from this pass. "Meets" below means: built here and exercised
by the toys. Running the pass on QuickJS itself, on its own branch, CTK-JS-020 then found four gaps the toys had not
shown, and fixed them there (commit 0253e0c). Those fixes are **not** in this ticket's pull request:

- R0: the inliner kept its limit of 4 000 values per caller, and QuickJS's interpreter is larger, so no helper was inlined.
- R4: `spec.private` on `alloca` memory made a new region at every evaluation of its node, so phase 2 looked for a region
  phase 1 had not recorded, and specialization failed with an internal error.
- Two addresses into one region could not be compared or subtracted (`while (sp > stack_buf)`).
- A value stored as `f64` and loaded as `i64` (the NaN-boxing union) was refused.

With them, its commit 3c075bd reports `sum(1000000)` in QuickJS at 497.7 M instructions interpreted and 198.9 M
specialized, a factor of 2.5. That is CTK-JS-020's measurement, not one made here.

Where each requirement stands in this ticket's code:""")
rep("| R0 | helpers inlined before specialization | **meets** |", "| R0 | helpers inlined before specialization | meets on the toy; **not for QuickJS's size** (fixed in CTK-JS-020) |")
rep("| R4 | `spec.private` over `alloca` memory | meets, untested | a dynamic address named by `spec.private` becomes a region (`Spec.value`); no toy uses `alloca` |", "| R4 | `spec.private` over `alloca` memory | **does not meet** (fixed in CTK-JS-020) | written, but no toy uses `alloca`, and QuickJS showed it broken (above) |")
rep("the spike refuses the store with the region named |", "the spike refuses the store. CTK-JS-020 avoids the need for now: its patch keeps the pointers out of the frame record |")
rep("| R10 | a differential per-copy check on handlers that call the runtime | meets | `checkCopies` runs the runtime's functions on both sides and compares the calls;", "| R10 | a differential per-copy check on handlers that call the runtime | meets in part | `checkCopies` runs the module's own functions on both sides and compares the calls, but nothing after an import or a `call_indirect` (§6.2);")
rep("""guarded (section 4.5), for calls; (5) a resume-point key for generators (item 7). Item (2) and the call half of (1) work
today; the store half of (1), (3), (4) and (5) do not.""", """guarded (section 4.5), for calls; (5) a resume-point key for generators (item 7). The pointer-valued key and the call half
of (1) work here; `alloca` buffers need CTK-JS-020's fix (section 9.6); the rest is not built.""")
rep("address becomes a region); (3)", "address is meant to become a region); (3)")
rep("and `ctk_assume_private` on an `alloca`d buffer (supported: a dynamic", "and `ctk_assume_private` on an `alloca`d buffer (a dynamic")

c = s.index("Since the change reaches `packages/mid`, it reaches every compiler and apps/js.")
s = s[:c] + """The user asked for minimal testing ("minimize testing to what is exactly necessary"), so there is one verdict, on the final
code, native only. `scripts/07-gate-checkpoint.sh` sends it:

| request | commit | result |
|---|---|---|
| r4332 | 5273eb7 | cancelled after 32 s: CTK-JS-020's requirements were about to change the pass |
| r4412 | 8d9c67d | the whole checkpoint, cancelled after 52 min to narrow it; 1 092 of 3 999 items had run, none failed |
| **r4512** | fcc0ed4 | **PASS** after 30.7 min, narrowed: 2 939 required items, 2 812 passed, 127 known failures the suites allow |

r4512 covers the tests and type-checks of `packages/mid` and `apps/c`, the spec suite and the benchmarks' checksums on
x86-64 and AArch64, and on x86-64 c-testsuite (219 passed, 1 known failure), torture (1 518 passed, 126 known failures),
libc-test, Doom, Lua, SQLite and zstd. Commits after fcc0ed4 change only this ticket's folder.

It leaves out suites the change does reach and the full plan would run: the tests of `packages/backend`, `apps/wasm`,
`apps/js` and `apps/workbench`, the JS package ladder, the JS benchmarks and the collector's stress tests. The part of the
change that can affect them is the merging of duplicate block parameters (section 7). They run in the `pr` or `integrate`
verdict, or not before the merge if neither is sent.
"""
open(p, 'w').write(s)

p = T + '/log/01-diary.md'
s = open(p).read()
rep("## 2026-12-11 21:40 — The design, first", "## 2026-12-11 21:12 — The design, first")
rep("## 2026-12-11 22:00–23:30 — Step 1: the pass on the toy", "## 2026-12-11 21:12–21:26 — Step 1: the pass on the toy")
rep("## 2026-12-12 00:00 — Step 2: the tagged toy and the facts", "## 2026-12-11 21:26–21:37 — Step 2: the tagged toy and the facts")
rep("## 2026-12-12 01:00 — Tests, docs", "## 2026-12-11 21:42 — Tests, docs")
rep("## 2026-12-12 01:20 — CTK-JS-020's R0", "## 2026-12-11 21:48 — CTK-JS-020's R0")
s = s.rstrip() + """

## 2026-12-11 22:40 — A full design report, a narrower checkpoint, and the scripts

Three instructions from the user, through the coordinator:

- A full design report in the ticket. Added to design-doc/01: the pseudocode (§3.2), abstract memory against scalar
  replacement (§3.8), tests and gate (§10); key files related with `docmgr doc relate`. The leftover Python the
  coordinator saw in the document was in the worktree only, from a heredoc edit of mine that went wrong (it pasted its own
  source and cut off §9); no commit has it.
- "minimize testing to what is exactly necessary". r4412, the whole checkpoint on 8d9c67d, was cancelled after 52 min
  (1 092 of 3 999 items run, none failed) and replaced by r4512, narrowed (`scripts/07-gate-checkpoint.sh`).
- "save scripts and other important intermediary files in the ticket's scripts/", then "it's more about the scripts and
  \\"real\\" documents". Scripts 05 to 11 are new here: the mains the debug drivers read (05), the recorder of the IR and
  the checks (06), the gate request (07), two edits of the design document (08, 09; the failed heredoc is not kept), and the
  two first drivers (10, 11), superseded by 01 and 02. 02 was extended to print the IR before, right after and at the end
  of specialization. `sources/02-*` to `04-*` are what 06 and 04 wrote; the callgrind files and binaries are not
  committed, and 04 makes them again. One-line shell commands were not scripts and are only in this diary where they
  mattered.

PR #80 opened at about 21:50, before any verdict.

The laptop rebooted at 22:53 and stopped the session, with the files above uncommitted. Nothing was lost.

## 2026-12-12 00:10 — Wrap-up: the verdict, and corrections

```
PASS after 30.7 min  checkpoint ctk-045/specialize on 8cb8e185df9ed3b7 (r4512)
  1909 items run, 1030 already proven; about 13.1 min of job time not spent
  corpus/c-testsuite engine=native @x64: 1 known failures (allowed; 219 passed, at least 219 required)
  corpus/torture engine=native @x64: 126 known failures (allowed; 1518 passed, at least 1518 required)
ledger: 2939 required items: 2812 passed, 127 known failures (suites that allow them)
```

Rereading the design report against the code, the recorded outputs and CTK-JS-020's branch, I found statements of mine that
were wrong, and corrected them (`scripts/12-design-doc-and-diary-corrections.py`):

- **Times in this diary.** Five headings carried times I had estimated, up to four hours late. They now follow the commit
  and file times.
- **R0 and R4.** The entry above says R0 is met and R4 "met but untested". On QuickJS neither held: CTK-JS-020 had to lift
  the inliner's caller limit (R0) and make `alloca` regions stable (R4), in its commit 0253e0c. Neither fix is in this PR.
- **R10** is met in part: a copy that calls an import or makes a `call_indirect` is not compared past that call.
- `assertFacts` is used by one unit test; the report said the toys run with it, on the interpreter and natively.
- Order facts come from signed comparisons only; the report said unsigned ones too. The check has no boundary values of its
  own for tags; the report said it has.
- The tagged `sum` stays in integers up to n = 65 536, not 92 681; the `i + 1` that remains is an `i64.add` and a wrap, not
  one 32-bit add.
- The toy's IR, node count (85, not 62) and checked states were from before the toy changed for R0, R5 and R11.

Commits: 9ebb5ab (ticket, design), ec274c3 (the pass, facts, intrinsics), 07f4b57 (check, branch facts), 5273eb7 (tests, docs),
8d9c67d (R0, R5, R11), fcc0ed4 (design report), 57a972b (scripts and sources), and the commit of this entry.

Assessment: go for QuickJS's integer subset, which CTK-JS-020 is doing. Open: its fixes to the pass must reach main with its
branch; R6, R7, R8, constant-object facts and the resume key are not built; the suites r4512 left out (design-doc/01 §10).
"""
open(p, 'w').write(s)

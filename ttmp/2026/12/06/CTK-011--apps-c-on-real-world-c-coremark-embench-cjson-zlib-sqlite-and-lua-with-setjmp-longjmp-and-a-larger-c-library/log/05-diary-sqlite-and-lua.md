---
Title: 'Diary: SQLite and Lua'
Ticket: CTK-011
Status: active
Topics:
    - compiler
    - c
    - webassembly
    - rv32
    - esp32-p4
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Phases P5 and P6 of CTK-011: SQLite 3.54.1 with speedtest1 (rung 5) and Lua 5.4 with its official test suite (rung 6) on ctk-c, on interp, native and rv32emu."
LastUpdated: 2026-12-06T13:49:44.865947424-05:00
WhatFor: "What the sqlite-lua agent was asked, did, found and committed, in order, with the exact failures."
WhenToUse: "To resume P5/P6, to review their commits, or to rerun the SQLite and Lua campaigns."
---

# Diary: SQLite and Lua

The diary of the agent "sqlite-lua" (phases P5 and P6 of CTK-011), on branch `ctk-011/sqlite-lua` in the worktree
`compiler-toolkit-wt/rw-sqlite-lua`. Entries are in chronological order. My scripts take the block 50–59 in the
ticket's `scripts/` folder.

## Step 1: The brief, the reading, and the pinned downloads

The coordinator gave me rungs 5 and 6 of the ladder: SQLite with speedtest1, then Lua 5.4 with its official test
suite, on ctk-c, passing on interp, native and rv32emu. This step is the reading (plan, the harness diary, the
setjmp reference, apps/c's README, the harness code) and finding the exact archives with their published hashes. No
code changed.

### Prompt Context
**User prompt (verbatim):** the user's requests, as the coordinator quoted them in the brief:
- "can we start more projects now? or do we need to wait on something"
- then the user chose "SQLite + Lua" for one agent (QuickJS has its own agent).

**Assistant interpretation:** P5 and P6 of the plan: a manifest and a configuration for SQLite 3.54.1 (amalgamation +
speedtest1, `SQLITE_THREADSAFE=0`, no extension loading, a VFS over WASI), oracles (speedtest1 against the reference
build, `PRAGMA integrity_check`, SQL scripts with known results); then Lua 5.4's interpreter and `lua-5.4.x-tests`
(oracle: its asserts and `final OK`); fix what ctk-c refuses or gets wrong, with regression tests; library additions in
new files under `apps/c/libc/src/` (stdio.c and fd.c belong to the harness agent); results in the harness report;
counts (lines, compile time, module size against clang's), no timing; report what blocks the board.
**Inferred user intent:** Real-world C running correctly on every engine, the two largest programs of the first
ladder, while other agents work on QuickJS and the harness.
**Commit (code):** N/A (reading)

### What I did
- Worktree `rw-sqlite-lua`, branch `ctk-011/sqlite-lua` at 5968912, clean (untracked: none).
- Read: the plan (`design-doc/01-plan-…`), `tasks.md`, the coordinator's diary (Step 2: the SQLite probe), the harness
  diary 02, `reference/01-setjmp-and-longjmp-in-ctk-c.md`, `apps/c/README.md`, both AGENTS.md files,
  `apps/c/realworld/{realworld,manifest,build,fetch,run}.ts` and `zlib/manifest.json`.
- `docmgr doc add --ticket CTK-011 --doc-type log --title "Diary: SQLite and Lua"` → `log/05-diary-sqlite-and-lua.md`.
  Told the coordinator (05 and scripts 50–59), since the QuickJS agent's branch may pick 05 too.
- SQLite: `https://sqlite.org/download.html` lists
  `PRODUCT,3.54.1,2026/sqlite-src-3540100.zip,14899528,877c6f49…22ad` and
  `PRODUCT,3.54.1,2026/sqlite-amalgamation-3540100.zip,2990966,92281c86…8e30` (SHA3-256). Downloaded the source zip into
  a new scratch directory: `openssl dgst -sha3-256` gives `877c6f4996ce7adb368686bce21638de9e3d91534832ad3d9d119037d1bc22ad`
  (equal), sha256 `387e7f6cad4797b17848c07d453dc6606917bb356a6cfe5a3abafd38c240c71b`. The coordinator's amalgamation
  zip: SHA3-256 `92281c86…8e30` (equal), sha256 `0a9c8e34…ad1f9`. The amalgamation has `sqlite3.c`; `speedtest1.c` is
  only in the source zip (`test/speedtest1.c`, 116,821 bytes), so the manifest pins both archives.
- Lua: `https://www.lua.org/ftp/` lists `lua-5.4.9.tar.gz` (2026-08-10, 373429 bytes, sum
  `2335b6c582a52654f94612bf10d2f4672805d05329aa6568b1d8cd9e5c6fb8e6`), and `https://www.lua.org/tests/` lists
  `lua-5.4.9-tests.tar.gz` (137260 bytes, `7d971845f545ffc09fbb3128a86b2c6524161c70d0fdf0154a16e8c00c343fca`); lua.org's
  sums are sha256, so they go into the manifest as they are.

### Why
- speedtest1 has `--verify`, which hashes every result row (RC4-like, `Verification Hash: N hex`): an oracle that
  covers everything the queries returned, compared with the reference build's, without trusting SQLite's code.

### What worked
- Both published hashes match the downloads.

### What didn't work
- N/A

### What I learned
- The harness extracts a manifest with several archives into `0/`, `1/`, … under the extraction (`root` is then `""`).
- speedtest1 includes `<unistd.h>` only under `__linux__` (ctk-c does not define it) and times through the VFS's
  `xCurrentTimeInt64`; its timings must be dropped before comparing output (`ignoreLines`).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
- Scratch: `/tmp/claude-1000/s/143966256292/scratchpad/sqlite-dl/` (source zip), `…/lua-dl/` (the two index pages).

## Step 2: Course change from the coordinator — native builds allowed; native performance wanted

While I was designing the SQLite configuration, the coordinator relayed two decisions of the user. They change the
oracles and add a timing task, so they are recorded here as they came (plan updated on `ctk-011/realworld` in 1ef3f17
and 558de8a, sections "Oracles" and "Performance against native").

### Prompt Context
**User prompt (verbatim):** relayed by the coordinator:
1. "you can build and run it, it's vetted source. that's ok"
2. "we do want native performance measurements"

**Assistant interpretation:** (1) The pinned, sha256-checked official releases of SQLite and Lua and their test suites
may now be built and run natively (gcc or clang, their own Makefiles and test drivers), in their own directories under
`_third_party/` (on uu, `~/ctk-uu/`), never in the repository, nothing installed system-wide; anything else downloaded
stays untrusted. The native build is a third oracle beside the project's own checks and the clang→wasm32 reference;
where native and Wasm differ for good reasons (64-bit long and pointers, libc formatting), the wasm32 reference
decides. gcc on uu can serve as a reference there. (2) Time speedtest1 at a fixed size and a few fixed Lua benchmark
scripts in four builds — gcc -O2 native, clang -O2 native, clang --target=wasm32 -O2 on our x86-64 backend, ctk-c -O1
on our x86-64 backend — ratios against native gcc, on the pve bench VM only (scripts 12 and 13: one lock, quiet VM,
steal time recorded), never on uu or the laptop; a numbered script in my 50–59 block that builds and times all four
from a clean checkout; the results JSON in this diary. Correctness on every engine first; time once a project passes.
**Inferred user intent:** Know how fast real programs run through our toolchain compared with native compilers, and
use the native builds to check correctness faster.
**Commit (code):** N/A

### What I did
- Read the plan's diff (`git diff 5968912 ctk-011/realworld -- 'ttmp/**/design-doc/*'`).

### Why
- N/A

### What worked
- N/A

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- The timing script (block 50–59) once SQLite and Lua pass on every engine.

### Code review instructions
- N/A

### Technical details
- N/A

## Step 3: Second course change — timing on uu, a parser bug coming, the time.h split

A second message from the coordinator, recorded as it came; it changes where timed runs go and divides the C
library work with the QuickJS agent.

### Prompt Context
**User prompt (verbatim):** relayed by the coordinator: "move all tests from pve to uu which is beefy beefy".
**Assistant interpretation:**
1. Timed runs go to uu, not pve. On uu the last L3 group (CPUs 12–15, 28–31) is reserved for timing;
   `~/ctk-uu/env` pins everything started through `17-uu.sh` to the other 24 CPUs (`nproc` says 24). Timed runs go
   through `19-uu-timed.sh OUT_STEM CMD…` (on `ctk-011/realworld`, synced to `~/ctk-uu/scripts/`): one lock, pinned to
   CPU 15, interference and CPU clock recorded in `OUT_STEM.state.txt`. uu now has clang-18, lld-18, csmith, cvise,
   cmake and ninja, so native gcc/clang builds and the clang→wasm32 reference all work there.
2. The QuickJS agent found that identifiers named like `Object.prototype` members (`constructor`, `toString`,
   `valueOf`, `__proto__`, …) break ctk-c's parser (plain-object alias tables); the fix (`Object.hasOwn` in parse.ts
   and sema.ts) will be cherry-picked into my branch. If SQLite or Lua hits it first: the same small fix locally, not
   committed as my own version.
3. time.h is split: QuickJS adds gettimeofday, clock_gettime, localtime_r/gmtime_r and `tm_gmtoff`; I add
   strftime/mktime and whatever else Lua's `os.date`/`os.time` need, in new .c files, header edits limited to added
   lines.
**Inferred user intent:** Use the big machine for everything, timing included, with a reserved, pinned CPU set; avoid
two agents fixing the same bug or editing the same header lines.
**Commit (code):** N/A

### What I did
- Noted; nothing to change yet (no timing done, no header edited).

### Why
- N/A

### What worked
- N/A

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- The timing script (block 50–59) uses `19-uu-timed.sh`, not pve's 12/13.

### Code review instructions
- N/A

### Technical details
- N/A

## Step 4: SQLite compiles; the native backend crashes on sqlite3VdbeExec; the dispatch of the basic-block scheme

With the manifest, a VFS of our own and the pinned archives in place, ctk-c compiled SQLite's amalgamation and
speedtest1 at the first try. The native engine then crashed in apps/wasm's register allocator on sqlite3VdbeExec.
The cause was on ctk-c's side: the basic-block scheme's dispatch listed every block. I changed the dispatch to enter
only the blocks that need it, after which the native engine compiles the module in 52 s and runs it — up to a wasm
trap in speedtest1's test 140, which also happens on the interpreter (Step 5).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Get SQLite through ctk-c and onto the three engines.
**Inferred user intent:** Real-world C running correctly on every engine.
**Commit (code):** pending (the dispatch change gets its own commit with a test, at the coordinator's request)
(Note added in Step 5 by sqlite-lua: committed as 05c4489 — "ctk-c: the basic-block scheme's dispatch enters only
the entry, backward-jump targets and setjmp landings".)

### What I did
- `apps/c/realworld/sqlite/`: `manifest.json` (two archives: the amalgamation and the source zip, for
  `test/speedtest1.c`; defines `SQLITE_OS_OTHER=1 SQLITE_THREADSAFE=0 SQLITE_OMIT_LOAD_EXTENSION=1`), `vfs.c` (our
  VFS "ctk" over open/pread/pwrite/ftruncate/fsync/fstat/unlink/access: locks always granted, iVersion 2 without
  xShm, temporary files `/.sqlite-tmp-N` deleted on close, a fixed xorshift random sequence so that every build makes
  the same choices), `sqltest.c` (runs SQL scripts, prints every row, checks `-- expect:` / `-- error:` comments,
  ends with `PRAGMA integrity_check`), `known.sql` (71 statements whose results I worked out by hand: sums,
  primes below 1000, F(90), 64-bit edges, joins, windows, transactions and savepoints, constraint errors, text and
  printf, reals that print exactly, blobs, SQLite's own calendar, JSON, a 1000-row table with an index, deletes and
  VACUUM, a second database file attached, detached and attached again).
- `realworld.ts fetch sqlite` downloaded both archives into `_third_party/archives`, checked their sha256 and
  extracted them (`sqlite-3.54.1/0/…amalgamation…`, `…/1/sqlite-src-3540100`).
- The native gcc build (allowed since Step 2), in `_third_party/native-sqlite-3.54.1/`:
  `gcc -O2 -DSQLITE_THREADSAFE=0 -DSQLITE_OMIT_LOAD_EXTENSION=1 … sqlite3.c` + `sqltest.c` (SQLite's unix VFS):
  `sqltest: 71 statements, 71 checked, 0 failed, 0 unexpected errors` — my expectations hold (after three
  corrections before the run: `eng;ops` not `eng|ops`, `unhex()` prints as a blob, no `sign()`).
- ctk-c: `ctk-c speedtest1.c sqlite3.c vfs.c -I … -D…` → 821,005 bytes in 31.7 s, 1.25 GB max RSS (first try, no
  source change). In the harness (`realworld.ts build sqlite`): `ctk-c 821052 bytes, 289297 lines, 20548 ms`,
  `reference 1224839 bytes` (clang -O2 + ctk-c's library).
- Scripts 50 (`50-run-module.ts ENGINE MODULE DIR ARG…`: one module on one engine) and 51 (`51-fn-stats.ts`: the
  largest functions of a module).

### Why
- Our own VFS rather than SQLite's unix VFS: SQLite's os_unix.c needs fcntl locks, mmap, pthreads and more POSIX than
  WASI has; a VFS of ~230 lines over the calls the library has is easier to trust, and the same file goes into the
  ctk-c build and the clang reference.

### What worked
- clang's module compiles on the native engine in 37.5 s and runs `speedtest1 --verify --size 5 --memdb`:
  `Verification Hash: 1235255 446bc256109febab75a5efc5558b33506464d18cabd8d34d`.

### What didn't work
- Native engine on ctk-c's module (`50-run-module.ts native st1.wasm … --verify --size 5 --memdb`), after
  445.51 s and 3,960,288 KB:
  ```
  RangeError: Set maximum size exceeded
      at Set.add (<anonymous>)
      at Round.addEdge (apps/wasm/src/backend/common/regalloc.ts:528:17)
      …
      at emitModule (apps/wasm/src/backend/x64/module.ts:166:11)
  ```
  `51-fn-stats.ts` on both modules:
  ```
  ctk-c: instrs 16945  locals 547  blocks 1702  loops 1   br_table-targets 1602  calls 392  sqlite3VdbeExec
  clang: instrs 22509  locals  47  blocks 1088  loops 75  br_table-targets  271  calls 470  sqlite3VdbeExec
  ```
  For whoever takes apps/wasm's side (a huge function should degrade, not crash): that function — 16,945
  instructions, 547 locals, 1,702 blocks, one loop around a 1,602-entry br_table — is the test case; the module is
  `speedtest1.c + sqlite3.c + vfs.c` at 5968912 + the parser fix.
- On the interpreter, size 1 is very slow: `500 INSERTs … 15.851s`, `25 SELECTS, numeric BETWEEN, unindexed …
  111.884s`, then `140 - 10 SELECTS, LIKE, unindexed … wasm trap: out of bounds memory access` (exit 134, 479.7 s).

### What I learned
- ctk-c's basic-block scheme (functions with goto, setjmp, or a switch with case labels below its top level) put
  every block into the dispatch `br_table`. For the engines that made every block a successor of the loop's head, so
  every local that some block reads before writing it was live around the whole loop: an interference graph of more
  than 2^24/2 edges in sqlite3VdbeExec.

### What was tricky to build
- The fix keeps the meaning of the state: 0 is still the entry. The dispatch numbers its entries as they are needed:
  block 0, then each target of a backward jump and each setjmp landing block, in the order found; the setjmp sites
  store the entry number (G_JSITE), not the block index.

### What warrants a second pair of eyes
- `codegen.ts` `cfgBody`: `enter(j)` is called while the blocks' code is generated (inside `jump`), and the
  `br_table` is built after it; the setjmp landing blocks are entered before any jump.

### What should be done in the future
- apps/wasm's allocator: degrade on huge graphs (coordinator's note: not mine unless the dispatch change leaves one).

### Code review instructions
- `apps/c/src/codegen.ts` `cfgBody`; test `the basic-block scheme's dispatch enters only the entry and the targets of
  backward jumps` in `apps/c/test/compile.test.ts`.

### Technical details
- After the change: `[50] native: compiled …/st2.so in 52080 ms` (2,264,024 KB max RSS), then the same trap at test
  140 as on the interpreter.

## Step 5: A miscompile — constants folded into a load's offset when the address wraps

speedtest1's test 140 trapped ("out of bounds memory access") on the interpreter and on native, and so did
`SELECT printf('%.1f', 3.14159);` in sqltest. It was not SQLite: ctk-c's peephole rule that moves `c` from
`load(x + c)` into the load's offset assumed that the sum cannot wrap. Wasm adds the offset to the address without
wrapping, so when `c` contains a global's address and `x` is negative the access goes to 2^32 + A. I bisected it to
the `reassoc` pass, then to one function (SQLite's `powerOfTen`, `aScale[g + 13]` with g < 0), reduced it to
`buf[i + 1]` with i = -1 (which traps even without reassoc), fixed the rule and committed it alone with regression
tests, as the coordinator asked.

### Prompt Context
**User prompt (verbatim):** see Step 1. Coordinator (relayed, after I reported the bug): "The offset-fold miscompile
is important; it goes into ctk-006/wasm too … Commit it on its own … At least `buf[i + 1]` with i = -1, and the
powerOfTen shape (`a[g + 13]` with g < 0 after reassoc), at -O0 and -O1 on every engine. Soundness: … check that and
write the argument into the code comment. Benchmarks: count, don't time … Fuzzing gap: note in the diary why Csmith
did not find this."
**Assistant interpretation:** Find the cause of the trap, fix it in ctk-c with a sound condition, prove it on every
engine, count its cost, and say why the fuzzers missed it.
**Inferred user intent:** A correct compiler first; a bug class closed with an argument, not a patch.
**Commit (code):** 8b7d3e7 — "ctk-c: fold a constant into a load's or store's offset only when the address cannot
wrap"

### What I did
- Bisected the passes with the new script `52-pass-bisect.ts` (O0, O1, O1 without each pass; interp), on sqltest
  with a one-line script `q.sql` = `SELECT printf('%.1f', 3.14159);`:
  ```
  node --conditions=ctk-source --stack-size=4000 $SC/52-pass-bisect.ts --want "3.1" --dir $Q/k2 \
    --only O1,reassoc,tre,licm,sr,cse,loads -I $S -DSQLITE_OS_OTHER=1 -DSQLITE_THREADSAFE=0 \
    -DSQLITE_OMIT_LOAD_EXTENSION=1 apps/c/realworld/sqlite/sqltest.c $S/sqlite3.c apps/c/realworld/sqlite/vfs.c \
    -- :memory: q.sql
  O1: BAD (exit 134, trap out of bounds memory access) (19 s)
  O1 without reassoc: good (19 s)
  O1 without tre: BAD (exit 134, trap out of bounds memory access) (20 s)
  …  (licm, sr, cse, loads: BAD)
  ```
- Bisected the functions: a temporary hook in opt.ts (`CTK_REASSOC_ONLY=FILE`: reassoc only in the listed
  functions; reverted with `git checkout`) and a halving loop (`bis.sh`/`bisect.sh` in the scratchpad):
  `115 first half: BAD … 1 second half: O1: BAD … culprit: powerOfTen`. The interpreter's trap trace had named
  `sqlite3ExprCodeExprList` as the innermost frame, which was misleading; bisection was the reliable route.
- powerOfTen reads `aScale[g + 13]` (u64) with g in [-13, 12]. reassoc's `shl-add-const` turns the address into
  `(g << 3) + (aScale + 104)`, and peep then moves `aScale + 104` into the offset: for g < 0 the access is
  2^32 + aScale + 104 + 8g.
- Reduced it: `neg.c` (`buf[i + 1]`, `tab[g + 13]`, `words[i + 3]`, a store `words[i + 2] = v`) traps at -O1 even
  with reassoc off — peep's `add-add` already gathers `i + (buf + 1)`. gcc -O2 prints `1 a 10 99`.
- The fix (`apps/c/src/opt.ts`): `foldable(x, c, o)` = c ≥ 0, o + c ≤ 2^32 - 1, and either o + c ≤ 1024
  (`LOWEST_OBJECT`) or `nonNegBound(x)` proves x in [0, 2^31) (narrow unsigned loads, masks, shr_u, rem_u,
  comparisons, sums/shifts/products of such values while they stay ≤ 2^31 - 1, select). The rules
  `${load}-offset` and `${store}-offset` use it.
- The soundness argument, now in the comment: the program accesses A = r + o with r = (x + c) mod 2^32; folding
  makes wasm access x + c + o unwrapped, which differs exactly when r < c. Any access the program may make is to an
  object, and codegen.ts places nothing below DATA_BASE = 1024: static data from 1024 to dataEnd, the shadow stack
  between dataEnd and stackTop (= dataEnd rounded up to 16 + the stack size; it grows down towards the data, never
  below it), the heap from `__heap_base` = stackTop (malloc.c starts at `(__heap_base + 15) & ~15` and grows memory
  at the end). So A ≥ 1024, r ≥ 1024 - o, and o + c ≤ 1024 gives r ≥ c: exact. Larger constants are globals'
  addresses (or big field offsets), where the rest of the sum may be negative; then x must be provably
  non-negative (x < 2^31 and c < 2^31, so x + c < 2^32).
- Tests: `apps/c/test/programs/neg-index.c` with clang's output as `neg-index.expected` (via CTK-008's
  `02-expected-from-clang.ts`; programs.test.ts runs it structured and `--goto-all`), and
  `apps/c/test/negindex.test.ts` (with the C library: -O0, -O1, -O1 without reassoc on interp, rv32emu and native).
  With the fix stashed: `ℹ pass 1 / ℹ fail 3`; with it: `ℹ pass 4 / ℹ fail 0`.
- Benchmarks, counted (`54-bench-counts.ts`, new; the gate worktree at 05c4489 as "before"):
  ```
  benchmark       bytes            instrs           loads+stores   offset>=1024
  nbody           1476→1476        499→501 (+2)     55→55          8→4 (-4)
  fannkuch        691→702 (+11)    296→305 (+9)     19→19          15→8 (-7)
  sha256          1732→1747 (+15)  673→683 (+10)    64→64          6→1 (-5)
  jacobi2d        965→981 (+16)    412→419 (+7)     18→18          8→9 (+1)
  ```
  the other nine (fib, sieve, matmul, mandelbrot, chacha20, crc32, quicksort, xorshift64, binary_trees) are
  unchanged.
- README (apps/c): the sentence on offset folding now says when it happens.

### Why
- A wrong-code bug at -O1 in the default pipeline; every program indexing a global array with a negative partial
  index is affected (SQLite's float printing on the first `%f`).

### What worked
- Pass bisection, then function bisection with a temporary hook; 20 s per probe on sqltest.

### What didn't work
- The first run of the halving helper failed silently: it resolved the list's path after `cd`. Fixed with
  `L=$(realpath "$1")` before the `cd`.
- `54-bench-counts.ts ../rw-sqlite-lua-gate` first failed with `Cannot find package
  '@go-go-golems/compiler-toolkit' imported from …/rw-sqlite-lua-gate/apps/c/src/wir.ts` (no node_modules in the
  gate worktree); `npm ci` there fixed it.

### What I learned
- Why Csmith did not find it (the coordinator's question): Csmith generates only programs without undefined
  behaviour, and it keeps array indices in range by construction — it never forms `a[e + k]` where `e` alone is
  negative and only the sum is a valid index. `buf[i + 1]` with i = -1 is valid C only through the expression as a
  whole; as far as I know Csmith's index expressions are constants or loop variables over the array's bounds, all
  non-negative. The rule is wrong only for a negative partial sum plus a global's address, so Csmith's
  programs never reach the failing case. A targeted generator would emit `G[e + k]` with e < 0 ≤ e + k on globals
  (address ≥ 1024), as loads and stores, at -O1 (the fuzz agent may want one).
- GCC torture and c-testsuite did not catch it either: their baselines (216/217/217, 1455) were measured with the bug
  in place, so none of their programs reaches the failing case at run time.

### What was tricky to build
- The condition had to account for an offset the access already has (o): the first version checked only c.

### What warrants a second pair of eyes
- `LOWEST_OBJECT = 1024` depends on the layout in codegen.ts (`DATA_BASE`, stack above data, heap above stack). A
  layout change (e.g. a stack below the data, as some toolchains place it) would break the argument; the comment
  says so.

### What should be done in the future
- Merge into ctk-006/wasm (coordinator). A targeted fuzz generator (above).

### Code review instructions
- `apps/c/src/opt.ts`: `nonNegBound`, `LOWEST_OBJECT`, `foldable`, the `-offset` rules. Run
  `cd apps/c && node --conditions=ctk-source --stack-size=4000 --test test/negindex.test.ts`.

### Technical details
- Gates for this commit: run together with Step 6's on uu (Step 7).

## Step 6: A dense switch in the basic-block scheme becomes one br_table

sqlite3VdbeExec and luaV_execute contain `goto`, so ctk-c lowers them to basic blocks; there a `switch` was a chain
of a compare and a `br_if` per case (about 190 cases in the VDBE, 83 in Lua's VM), paid before every VM instruction.
The coordinator had assigned this to me as a separate commit. A dense switch whose targets all follow its block is
now one `br_table`.

### Prompt Context
**User prompt (verbatim):** see Step 1. Coordinator (relayed): the switch lowering (br_table for `switch` in the bb
scheme) is mine, as a separate commit.
**Assistant interpretation:** Use br_table for dense switches in goto functions, as the structured lowering does.
**Inferred user intent:** VM-style C (SQLite, Lua) at a reasonable speed on every engine.
**Commit (code):** 8f13515 — "ctk-c: a dense switch in the basic-block scheme is one br_table when its targets
follow it"

### What I did
- `codegen.ts`: `switchTable(t, from, index, X)` returns a `br_table` (index = value − min, default = the default
  block's label) when the switch is i32, has ≥ 4 cases, a range ≤ 4096 and ≤ 3·values + 4 (the structured switch's
  rule), and the default and all case blocks come after the switch's block (forward targets are labels `X[j]`; a
  backward one would need the dispatch). Otherwise the chain stays.
- Test in compile.test.ts: a small VM with `goto next`, a case range `6 ... 8`, `case 10` and a default; at -O0 and
  -O1 it must have a br_table of 11 labels, no `i32.eq`, and gcc's results (`-4 -1 1007`). Without the change it
  fails.
- `node --test test/programs.test.ts test/sjlj.test.ts test/compile.test.ts test/negindex.test.ts`: `ℹ pass 145 /
  ℹ fail 0`.

### Why
- The interpreter is slow enough that the Lua suite and speedtest1 need every factor; native and rv32emu benefit
  as well.

### What worked
- Lua 5.4.9 built with ctk-c, `for i=1,100000 do s = s + i % 7 end` on interp: 28.2 s before (Step 4's build),
  13.2 s after (wall, with startup; laptop, not a timing run). rv32emu: 33.2 s.

### What didn't work
- My first expected value in the test was wrong (`vm(p) == -12`); gcc on the same program printed `-4 -1 1007`, and
  the test uses those.

### What I learned
- N/A

### What was tricky to build
- Nothing beyond the forward-target condition.

### What warrants a second pair of eyes
- Switches whose default is before the block (a loop back to the switch) keep the chain; a later change could
  route the default through the dispatch.

### What should be done in the future
- N/A

### Code review instructions
- `apps/c/src/codegen.ts` `switchTable` and its call in `cfgBody`; the test "a dense switch in the basic-block
  scheme is one br_table when its targets follow it".

### Technical details
- N/A

## Step 7: speedtest1 matches the reference; Lua's official suite says "final OK"; libc gaps found by a test

With Steps 4–6 in, ctk-c's speedtest1 gives the reference build's output line for line on native (`--size 5`) and on
the interpreter (`--size 1`, 486 s). Lua 5.4.9's official test suite passes natively in ctk-c's build, with and
without the suite's internal test library (`ltests`), once the shadow stack is 1 MB. A libc test for my new files
found that `SIG_IGN` equalled the first function pointer. The coordinator changed how agents use uu in the middle of
this step.

### Prompt Context
**User prompt (verbatim):** see Step 1. Coordinator (relayed, during this step): "Run 17-uu.sh from the coordinator's
worktree only … Don't use the copy in your branch. Why: a worktree on an older base had synced older copies of the
shared scripts (16-19, 30) over ~/ctk-uu/scripts/."
**Assistant interpretation:** Make the two projects pass on every engine, with the oracles from the brief; use the
coordinator's 17-uu.sh from now on.
**Inferred user intent:** Real programs, checked, on every engine.
**Commit (code):** cbb0af6 — "apps/c README: the basic-block scheme's dispatch lists only reachable entries; dense
switches there are br_tables"; the libc and manifest commits follow in Step 8.

### What I did
- uu: my gate chain's `17-uu.sh` in the scratchpad is now a symlink to the coordinator's
  (`compiler-toolkit-wt/realworld/ttmp/…/scripts/17-uu.sh`). The first 18-uu-gates run (05c4489) had used my
  branch's older copy, which may have synced older 16–19/30 into ~/ctk-uu/scripts/; the coordinator's 17 re-syncs
  them on every call (told the coordinator).
- Gates for 05c4489 on uu: `npm test exit 0` (every workspace's pass/fail lines 0 fail), spec v1 18830 / v2 27343
  passed, 0 failed on interp, native, native --checked, rv32, rv32-emu; c-testsuite interp 216, native 217,
  rv32emu 217 (the baseline; 3 compile errors as before).
- speedtest1 (ctk-c, HEAD 8f13515) against the clang reference, both on the native engine:
  `--verify --size 5 --memdb` → identical apart from timings, `Verification Hash: 1235255
  446bc256109febab75a5efc5558b33506464d18cabd8d34d`; ctk-c's module compiles natively in 39 s, 1.5 GB.
- The same at `--size 1` on the interpreter: `TOTAL… 476.108s`, `Verification Hash: 519829
  defa1b12567c85697a6d65b6877c82c932e9ee2cdb8cdea3`, the reference's output at `--size 1` identical (486 s wall,
  1.5 GB). By test set (s): cte 216, fp 105, main 84, json 28, orm 19, app 12, star 8, parsenumber 4.
- gcc -O2 natively with our VFS (`SQLITE_OS_OTHER`, vfs.c) at `--size 5 --memdb`: the same hash 1235255 446bc256…
  — the third oracle agrees.
- Lua, ctk-c build with `--stack-size 1048576`, native engine, the official suite (`lua-5.4.9-tests`, a fresh copy):
  `lua -e _port=true all.lua` → `final OK !!!` (`total time: 6.60s`). Without `_port`, main.lua fails at once
  (`main.lua:14: assertion failed!`: it runs the stand-alone interpreter through `os.execute`/`io.popen`, which
  WASI does not have) — `_port=true` is the suite's documented switch for that.
- With `ltests` (the suite's internal test library: `-I tests/ltests -I src '-DLUA_USER_H="ltests.h"'` + ltests.c;
  404,365 bytes, 12.4 s to compile): `final OK !!!`, 10.76 s, the API/opcode/GC tests that print "testC not active"
  in the plain build now run. Skipped there: `%a` with modifiers (ltests.h undefines `lua_number2strx`, so Lua's own
  formatter, which refuses modifiers, is used — the same in any build with ltests) and the pt_BR locale.
- Per-file times on the native engine with `_soft=true` (os.clock): calls 0.41 s, locals 0.20, cstack 0.15, db 0.08,
  constructs 0.07, math 0.07, sort 0.04, nextvar 0.025, the rest under 0.015.
- A libc test for my files, `test/libc/timefmt.c` (strftime over 12 instants incl. ISO weeks at year ends, 1900,
  2100, 9999; mktime normalisation; asctime/ctime; setlocale/localeconv; signal/raise), expected output from glibc with
  `TZ=UTC` (`TZ=UTC node … CTK-008/scripts/10-libc-expected.ts apps/c/test/libc/timefmt.c`).
- Four Lua benchmark scripts for the timing (`apps/c/realworld/lua/bench/`: fib, spectral, tables, strings), each
  printing a checksum; gcc's native Lua and ctk-c's Lua print the same.
- `55-native-perf.sh`: the four builds and the timed runs (Step 8).

### Why
- The brief's oracles: speedtest1's output and hash against the reference and against the native build; the suite's
  own asserts and "final OK".

### What worked
- Every oracle agreed once the miscompile was fixed; no source change to SQLite or Lua.

### What didn't work
- `cstack.lua` with the default 64 KB shadow stack: `testing stack-overflow in recursive 'gsub'` → `wasm trap: out
  of bounds memory access`. The shadow stack only holds address-taken locals, but Lua's C recursion (gsub's
  matcher, the parser) keeps buffers there; with `--stack-size 1048576` it passes. (A shadow-stack overflow runs into
  the static data below it and then traps; a guard would make it a clean error — not done.)
- `files.lua:8: assertion failed!` — `os.getenv"PATH"` must be a string; the runs need `PATH` in the environment
  (`ENVS="PATH=/usr/bin:/bin"` for 50-run-module.ts, `"env"` in the manifest).
- The first expected output of timefmt.c: gcc evaluated `printf("…", signal(SIGINT, SIG_IGN) == SIG_DFL,
  raise(SIGINT))` right to left, so glibc's run died of SIGINT (`Error: timefmt.c: SIGINT`); one call per statement.
- `diff` with ctk-c's output then showed `raise 0 got 0` (glibc: `got 10`): our `SIG_IGN` was `(__sighandler_t)1`,
  and the first address-taken function's table index is 1 (`(elem (i32.const 1) func 4 32)`), so the handler
  `on` *was* SIG_IGN and raise() ignored the signal. Now `SIG_IGN` is `(__sighandler_t)-2`, which no table index can
  be.
- glibc prints `%C` of year 1 as `0`, C11 says 00–99 (musl and ours: `00`); the test prints year 1 without `%C`.
- A native file database first failed (`Cannot open database file: speed.db`, then `SQL error: unable to open
  database file` in a temporary file): the VFS made relative names absolute by prefixing "/" and named temporary
  files `/.sqlite-tmp-N` — right under WASI (the preopened directory is "/"), wrong natively. Now
  xFullPathname prefixes `getcwd()` (ctk-c's returns "/") and temporary files are relative: native
  `--verify --size 2 --testset main,orm,json speed.db` → `Verification Hash: 1078264
  8a291a42d950ad6d78715d10c753e2acc312f7dfdbce893f`; `sqltest-gcc-vfs known.db known.sql` → 71/71.
- zsh does not split `$D` (`gcc $D …` with `D="-DA=1 -DB=0"` defined `SQLITE_OS_OTHER` as `1 -DSQLITE_THREADSAFE=0
  …`: `error: token "=" is not valid in preprocessor expressions`); flags written out.

### What I learned
- Interp costs: Lua's suite file by file with `_soft=true` takes from 2 s (gengc) to 409 s (calls) on the
  interpreter, db.lua 135 s; the whole suite in one process is hours there, so the interpreter and rv32emu get
  per-file runs (Step 8).
- A function pointer in ctk-c is a table index starting at 1: any C API with small integer sentinels for function
  pointers collides (SIG_IGN was one). SQLite's `SQLITE_STATIC` (0) and `SQLITE_TRANSIENT` (-1) are safe.

### What was tricky to build
- Keeping the VFS identical in all builds (wasm and native) so that the native build is an oracle for the same code.

### What warrants a second pair of eyes
- `SIG_IGN = -2`: correct for ctk-c (table indices are small); in the reference build (clang + ctk-c's library +
  lld) the same holds.

### What should be done in the future
- The CTK-011 setjmp reference (`reference/01-…`, the `$jsite` row) still says "a block index in the target's
  dispatch"; since 05c4489 it is the block's position in the dispatch's list (told the coordinator, not my file).

### Code review instructions
- `apps/c/libc/include/signal.h` (`SIG_IGN`), `apps/c/test/libc/timefmt.c`, `apps/c/realworld/sqlite/vfs.c`
  (`ctkFullPathname`, temporary names).

### Technical details
- WASI imports: speedtest1 `fd_write proc_exit args_sizes_get args_get clock_time_get fd_close fd_seek
  fd_filestat_get fd_filestat_set_size fd_sync fd_prestat_get fd_prestat_dir_name path_open path_filestat_get
  path_unlink_file fd_pread fd_pwrite`; Lua `fd_write fd_read proc_exit args_sizes_get args_get environ_sizes_get
  environ_get clock_time_get fd_close fd_seek fd_prestat_get fd_prestat_dir_name path_open path_filestat_get
  path_unlink_file path_remove_directory path_rename`.

## Step 8: The manifests on every engine, a harness bug, lua-nothrow, and the gates of the working tree

The manifests now hold the runs for all three engines, sized per engine. The first harness run on uu failed
everywhere natively because a fresh copy had no native runtime. The coordinator had already fixed that (50d64e8),
and I cherry-picked it. Lua has no clang reference: clang's setjmp needs wasm exception handling. A third program,
lua-nothrow, gives the reference and the timing a Lua that both compilers can build. The working tree (the three
compiler commits, the libc additions, the manifests) passed npm test, the spec suites, c-testsuite and the
benchmark checksums; torture and the full harness run were still going at the end of this step.

### Prompt Context
**User prompt (verbatim):** see Step 1. Coordinator (relayed): "-lctkwasm: this is already fixed in 50d64e8 on
ctk-011/quickjs … `git cherry-pick -x 50d64e8` and drop your pre-build workaround." and "lua-nothrow as the
reference and wasm-clang timing column is a good call. Say in the timing table that it is a different build of Lua
(errors abort), so nobody compares it to the setjmp build without knowing."
**Assistant interpretation:** Complete the manifests, get the harness running on uu, gate everything not yet gated.
**Inferred user intent:** The harness report as the record of what passes where.
**Commit (code):** c3c411a — the cherry-pick of 50d64e8 ("realworld: a stderrEmpty check; the native runtime is built
before the reference's .so"); 5f285c1 — scripts 50–55 and this diary.

### What I did
- SQLite manifest: speedtest1 `memdb` (`--verify --size 5 --memdb`, native), `memdb-small` (`--size 1`, interp and
  rv32emu, 1 h timeouts), `file` (`--verify --size 2 --testset main,orm,json speed.db`, native and rv32emu);
  program `sqltest` with `known-memory` and `known-file` (71 checked statements; `known-file` also compares
  `known.db` and `aux1.db` with the reference's).
- Lua manifest: `lua` (1 MB stack) with `hello`, `suite` (native: `-e _port=true all.lua`, PATH set, "final OK
  !!!") and 27 `file-*` runs for interp and rv32emu (`-e "_port=true _soft=true" X.lua`, exit 0; timeouts 6× the
  laptop's interpreter time, at least 900 s, rv32emu 3× that); `lua-T` (ltests) with `suite` on native;
  `lua-nothrow` (`LUA_USER_H="nothrow.h"`, `include: ["ours:"]`) with `hello` and four benchmark scripts at small
  sizes (fib 20, spectral 50, tables 5000, strings 2000), each checked against gcc's native output and the
  reference's.
- First harness run on uu (`realworld.ts all --engines native … sqlite lua`, fresh copy `~/ctk-uu/sqlite-w`):
  `running 0 runs`; every program `engine error: Command failed: cc -shared -o …/ctkc.so … -lctkwasm …` with
  `/usr/bin/ld: cannot find -lctkwasm`. Reported to the coordinator, who pointed to 50d64e8; cherry-picked as
  c3c411a (`git cherry-pick -x 50d64e8`), and 55-native-perf.sh no longer builds the host itself.
- The same run showed the Lua reference failing: `ldo.c:141:3: error: __builtin_setjmp is not supported for the
  current target` → `nothrow.h` (LUAI_THROW = abort(), LUAI_TRY runs the body, no jmp_buf) for the program
  lua-nothrow, documented as a workaround in the manifest. ctk-c builds it too: 216,101 bytes against 232,343 for
  Lua with its setjmp (−16,242 bytes, 7 %: the unwind checks after calls).
- On the interpreter, laptop: known.sql on a file database `sqltest: 71 statements, 71 checked, 0 failed, 0
  unexpected errors` (109 s), and `known.db`/`aux1.db` have the same sha256 as gcc's native build with the same VFS
  (3936287c… and ca7fa46e…). All 27 suite files exit 0 (from `gengc.lua 2.3 s` to `locals.lua 519.3 s`; db 135,
  sort 150, constructs 179, math 255, cstack 369, calls 409, gc 452).
- Gates for the working tree (8f13515 + cbb0af6 + c3c411a + the uncommitted libc and manifests), on uu as
  `sqlite2`: `npm test exit 0` (every workspace 0 failures; apps/c 235 tests per mode), spec v1 18830 / v2 27343
  passed, 0 failed on all five engines; c-testsuite interp 216, native 217, rv32emu 217 (baseline). Checksums on the
  laptop (`03-bench-checksums.ts`): `all checksums equal clang's`, module sizes as counted in Step 5.
- The checksums of the 05c4489 gate on uu were stopped after 3 of 13 (≈5 min per benchmark on a uu at load 25–34);
  the working tree's checksums replace them.

### Why
- The harness report is the deliverable; every engine needs a workload it can finish.

### What worked
- The byte-identical database files: the strongest oracle so far for the VFS and the B-tree code under ctk-c.

### What didn't work
- See above: `-lctkwasm` on a fresh copy; Lua's reference build.

### What I learned
- The interpreter is about 1,000–2,600× slower than the native engine on Lua's suite files.

### What was tricky to build
- Keeping the reference meaningful for Lua without changing the program that runs the suite.

### What warrants a second pair of eyes
- `apps/c/realworld/lua/nothrow.h`: used only by lua-nothrow; the suite never runs on it.

### What should be done in the future
- A reference for setjmp programs would need wasm exception handling in apps/wasm, or Emscripten-style SjLj
  with host-side invoke_* functions.

### Code review instructions
- `apps/c/realworld/sqlite/manifest.json`, `apps/c/realworld/lua/manifest.json`, `nothrow.h`.

### Technical details
- N/A

## Step 9: Native performance — speedtest1 and four Lua scripts in four (five) builds on uu

The timing the user asked for ("we do want native performance measurements") is done. Correctness came first:
every build gives the same output for every workload, including speedtest1's verification hash at `--size 50`.
Then all workloads ran under one `19-uu-timed.sh` lock on CPU 15. ctk-c is 1.58× native gcc on speedtest1, and
1.2–2.6× on the Lua scripts. clang's wasm32 build on the same backend is 1.22× and 0.9–1.4×.

### Prompt Context
**User prompt (verbatim):** see Step 2 ("we do want native performance measurements") and Step 3 ("move all tests
from pve to uu which is beefy beefy").
**Assistant interpretation:** Four builds (gcc -O2, clang -O2, clang --target=wasm32 -O2 and ctk-c -O1 on our x86-64
backend), fixed workloads, ratios against native gcc, timed only on uu's reserved cores, results JSON in the diary.
**Inferred user intent:** Know where ctk-c's code stands against native compilers on real programs.
**Commit (code):** 922de64 — "CTK-011 sqlite-lua: 55-native-perf.sh uses lua-nothrow for wasm-clang and says so in
its JSON; diary Step 8" (the script); the run used the tree at 922de64.

### What I did
- `17-uu.sh <worktree> sqlite2 bash ttmp/…/scripts/55-native-perf.sh ~/ctk-uu/results/perf-sqlite-lua-922de64
  922de64` (the coordinator's 17-uu.sh). The script: the harness's native run of speedtest1, lua and lua-nothrow
  (wasm builds, checked); gcc 11.4.0 and clang 18.1.8 builds of the same sources (our VFS, SQLITE_OS_OTHER, Lua
  without LUA_USE_LINUX) in `~/ctk-uu/_third_party/perf-sqlite-lua/`; one untimed run of each command, outputs
  compared with gcc's; then 3 timed runs each under one lock.
- Checks (all equal): `Verification Hash: 16501741 bd1c69f4051de5efb1c7cb4647924fee13680e627846fb0d` (speedtest1
  `--size 50 --memdb`, all four builds); `fib(35) = 9227465`; `spectral(600) = 1.274224131`; `tables(400000): first 6
  last 999999 sampled-sum 2062708099 keys 329721 found 65848`; `strings(200000): length 3529114 subs 200000 letters
  1154824 hash 1997748311 found 160000` (all five builds).
- The timed run: `before: load 23.10 …; cpu 15 at 3796 MHz`, 89 s, `other reserved CPUs during the run: cpu12 2.7%
  cpu13 0.8% …`, `cpu 15 clock: 3796 MHz before, 3789 MHz after`.

| workload | gcc s | clang | wasm-clang | ctk-c | ctk-c-nothrow |
|---|--:|--:|--:|--:|--:|
| speedtest1 --size 50 --memdb | 2.025 | 1.02 | 1.22 | **1.58** | – |
| lua fib(35) | 0.703 | 1.05 | 1.29* | **2.36** | 2.24 |
| lua spectral(600) | 0.717 | 1.19 | 1.43* | **2.63** | 2.85 |
| lua tables(400000) | 1.044 | 0.95 | 0.88* | **1.22** | 1.19 |
| lua strings(200000) | 0.386 | 0.99 | 1.02* | **1.36** | 1.37 |

Ratios are medians over gcc's median (3 runs each). \* wasm-clang for Lua is **lua-nothrow, a different build of
Lua** (nothrow.h: a Lua error aborts; no setjmp, which clang cannot compile for wasm32 here): compare it with
ctk-c-nothrow, the same source through ctk-c. ctk-c is Lua with its setjmp, as the test suite runs it.

The JSON (`~/ctk-uu/results/perf-sqlite-lua-922de64.json` on uu):

```json
{
 "label": "922de64", "date": "2026-12-06T15:57:49-05:00", "host": "uu", "gcc": "gcc (Ubuntu 11.4.0-1ubuntu1~22.04.3) 11.4.0", "clang": "Ubuntu clang version 18.1.8 (++20240731024944+3b5b5c1ec4a3-1~exp1~20240731145000.144)",
 "protocol": "19-uu-timed.sh, one reserved CPU; wall time of each process, 3 runs each; median and minimum in seconds; ratio = median / gcc median",
 "state": "before: load 23.10 18.85 22.39; cpu 15 at 3796 MHz; 2026-12-06T15:56:20-05:00 after: load 19.14 18.74 22.05; 2026-12-06T15:57:49-05:00; 89 s; exit 0 other reserved CPUs during the run: cpu12 2.7% cpu13 0.8% cpu14 0.4% cpu28 0.2% cpu29 0.1% cpu30 0.3% cpu31 0.1%  cpu 15 clock: 3796 MHz before, 3789 MHz after ",
 "notes": "Lua: wasm-clang is lua-nothrow, a different build of Lua (nothrow.h: a Lua error aborts, no setjmp), because clang has no setjmp for wasm32 without exception handling; ctk-c-nothrow is the ctk-c build of the same source and is the one to compare with wasm-clang; ctk-c is Lua with its setjmp, as the test suite runs it. SQLite: the same source in all four builds (our VFS, SQLITE_OS_OTHER).",
 "workloads": {
  "speedtest1": {"gcc": {"median": 2.0249, "min": 2.0090, "ratio": 1.00}, "clang": {"median": 2.0735, "min": 2.0650, "ratio": 1.02}, "wasm-clang": {"median": 2.4607, "min": 2.3715, "ratio": 1.22}, "ctk-c": {"median": 3.1985, "min": 3.1603, "ratio": 1.58}},
  "lua-fib": {"gcc": {"median": 0.7025, "min": 0.7021, "ratio": 1.00}, "clang": {"median": 0.7365, "min": 0.7343, "ratio": 1.05}, "wasm-clang": {"median": 0.9031, "min": 0.9027, "ratio": 1.29}, "ctk-c": {"median": 1.6560, "min": 1.6518, "ratio": 2.36}, "ctk-c-nothrow": {"median": 1.5727, "min": 1.5726, "ratio": 2.24}},
  "lua-spectral": {"gcc": {"median": 0.7170, "min": 0.7166, "ratio": 1.00}, "clang": {"median": 0.8552, "min": 0.8492, "ratio": 1.19}, "wasm-clang": {"median": 1.0258, "min": 1.0182, "ratio": 1.43}, "ctk-c": {"median": 1.8830, "min": 1.8742, "ratio": 2.63}, "ctk-c-nothrow": {"median": 2.0398, "min": 2.0379, "ratio": 2.85}},
  "lua-tables": {"gcc": {"median": 1.0435, "min": 0.9907, "ratio": 1.00}, "clang": {"median": 0.9961, "min": 0.9854, "ratio": 0.95}, "wasm-clang": {"median": 0.9140, "min": 0.9107, "ratio": 0.88}, "ctk-c": {"median": 1.2697, "min": 1.2583, "ratio": 1.22}, "ctk-c-nothrow": {"median": 1.2466, "min": 1.2370, "ratio": 1.19}},
  "lua-strings": {"gcc": {"median": 0.3857, "min": 0.3772, "ratio": 1.00}, "clang": {"median": 0.3834, "min": 0.3806, "ratio": 0.99}, "wasm-clang": {"median": 0.3952, "min": 0.3930, "ratio": 1.02}, "ctk-c": {"median": 0.5244, "min": 0.5243, "ratio": 1.36}, "ctk-c-nothrow": {"median": 0.5287, "min": 0.5263, "ratio": 1.37}}
 }
}
```

### Why
- The plan's "Performance against native": every rung with a workload timed in four builds, ratios against gcc.

### What worked
- The protocol: the reserved CPUs stayed idle (under 3 %), the clock steady, minimum and median within 1–5 %.

### What didn't work
- N/A (the run passed its checks the first time).

### What I learned
- On speedtest1 ctk-c is 1.30× clang's wasm32 build (3.199 / 2.461 s): the gap of the compiler alone, since both run
  through the same backend and WASI host.
- On Lua's fib and spectral (call- and VM-dispatch-heavy) ctk-c is 1.7–2.0× wasm-clang (ctk-c-nothrow against
  wasm-clang: 1.57/0.90, 2.04/1.03), on tables and strings 1.35× (library and allocator work, where ctk-c's and
  clang's modules share ctk-c's C library). The unwind checks cost little: ctk-c against ctk-c-nothrow is within
  ±8 % (fib 5 % slower, spectral 8 % faster — layout noise as much as checks).
- wasm-clang beats native gcc on tables (0.88): ctk-c's malloc against glibc's on a GC-heavy table workload, not
  the code.

### What was tricky to build
- Keeping the five builds on one source: the native builds use our VFS too, so speedtest1 is the same program in
  each.

### What warrants a second pair of eyes
- Three runs per command is enough for these spreads (min vs median ≤ 5 %) but not for differences under ~5 %.

### What should be done in the future
- The dashboard (coordinator): these numbers next to the kernels'. Where ctk-c loses on Lua: luaV_execute's code
  (Step 6's br_table helps; the locals of the basic-block scheme are the next suspect).

### Code review instructions
- `ttmp/…/scripts/55-native-perf.sh`; rerun with the command above (REPS, SQ_SIZE, CLANG override).

### Technical details
- See the JSON.

## Step 10: The full harness on uu, and RV32 branches beyond ±1 MiB

The first full harness run on all three engines passed everything on the interpreter and natively. Lua passed on
rv32emu except one file, which hit the emulator's instruction cap. SQLite failed on rv32emu before running:
compileRv32Image stopped with `jal to 1136446 bytes away is out of range`. ctk-c's sqlite3VdbeExec is more than
1.1 MB of RV32 code, so a branch inside it cannot reach the function's own trap stubs. The coordinator asked me to
fix that in the assembler, with general far branches through a scratch register, and to use the QuickJS agent's
`rv32Steps` for the instruction cap. Both are done; the gates and the rv32emu campaign follow in Step 11.

### Prompt Context
**User prompt (verbatim):** see Step 1. Coordinator (relayed): "Please fix the RV32 >1 MiB branch bug you found, on
your branch ctk-011/sqlite-lua … this needs general far branches, not just moving the stubs … Add an opt-in assembler
option naming a scratch register for far branches … Pass `farScratch: 't5'` when assembling … make sure … t5 is never
live into a label … If possible, add an assertion or a test that would catch it … Record the code size" and, on the
step limit: "don't add a new mechanism … merge ctk-011/realworld into your branch … Then set `rv32Steps` on the SQLite
and Lua runs that need it".
**Assistant interpretation:** Far forms for branches and jumps in packages/rv32's assembler (opt-in), t5 in the
RV32 backend, a check that the scratch is dead at far targets, tests, gates; merge; the budgets; the size gap.
**Inferred user intent:** SQLite on rv32emu (and later the board), and a measured code-size gap for CTK-014.
**Commit (code):** 1ff34ea — the merge of ctk-011/realworld; 3854dce — the rv32Steps budgets; the far-branch fix is
committed after its gates (Step 11).

### What I did
- The full harness on uu (`realworld.ts all --jobs 3 --engines interp,native,rv32emu --work ~/ctk-uu/sqlite-rw sqlite
  lua`, the native host pre-built because the cherry-pick of 50d64e8 came later):
  ```
  | SQLite + speedtest1 | 3.54.1 | 2 | 3/3 | 4/4 | 0/4 (4 engine error) | 5/5 |
  | Lua 5.4 and its test suite | 5.4.9 | 3 | 33/33 | 8/8 | 32/33 (1 engine error) | 5/35 (30 reference build failed) |
  ```
  (columns interp, native, rv32emu, ref; Lua's ref counts every run of lua and lua-T, which have no reference build;
  lua-nothrow's ref runs are 5/5). Compile: SQLite's two programs 575,286 lines in 115.5 s on the loaded uu, wasm
  1,542,884 bytes against clang's 2,370,614; Lua's three 90,134 lines, 95.1 s, 853,352 bytes (clang only for
  lua-nothrow: 292,013 against ctk-c's 216,101).
  Failures: SQLite on rv32emu `Error: jal to 1136446 bytes away is out of range` (4 runs); Lua `file-math` on
  rv32emu `Error: emu runtime: the call stopped (limit) after 2000000000 instructions`.
- The branch: a temporary log in asm.ts (restored from a copy; `git status` clean) printed
  `far branch f962 289947 1136450 {"op":"bltu","rs1":2,"rs2":31,"target":"trap9"}`, the stack-limit check of f962
  (sqlite3VdbeExec) to its own trap stub at the function's end.
- `packages/rv32/src/asm.ts`: `AsmOptions.farScratch` (an x register). With it, gas's sizes get a far class where the
  long form's jal would not reach: a conditional branch is the inverted branch over `auipc s, %hi; jalr zero, %lo(s)`
  (12 bytes; 10 after an inverted c.beqz/c.bnez), `j` is `auipc s; jalr zero` (8), `jal rd, label` is `auipc rd; jalr
  rd` (8, no scratch). `checkFarScratch`: a backward liveness analysis of the scratch over the section (successors:
  next line, branch target, jump-table labels after an indirect jump; none after ret/tail), and an error if it is live
  at a far branch's target. `Assembled.branches.far` counts the far forms. Without the option nothing changes.
- `apps/wasm/src/backend/rv32/module.ts`: `farScratch: X.t5` (t5 and t6 are never allocated; emit.ts writes t5 before
  every read within one value's sequence; the assembler now checks that for every far target).
- `packages/rv32/test/far.test.ts`: a 1.2 MB function (300,000 4-byte `addi` never executed) with five far forms:
  `bltu` forward taken, `beqz a0` backward not taken (c-eligible), `j` backward, `beqz a2` forward taken
  (c-eligible), `jal ra` backward with a return; run on the emulator: 1116, with rvc on and off. Without
  `farScratch` the same code is `out of range`. Below 1 MiB the bytes equal those without the option. And a label
  that reads t5 as a far target: `a far branch to FAR would overwrite t5, which is live there`.
  `npm test -w packages/rv32`: `ℹ pass 33 / ℹ fail 0`.
- SQLite's RV32 image now builds: `sq/st3.wasm image 3931200 bytes 194038 ms` (Lua's unchanged, 986,520 bytes).
- Merged ctk-011/realworld (1ff34ea: QuickJS's libc, its `rv32Steps`, RV32 spill-slot coalescing) with the fix
  stashed and reapplied; `rv32Steps: 1e11` on the 31 long rv32emu runs.

### Why
- SQLite could not run on rv32emu at all; the board will need the same once its code arena is larger.

### What worked
- The liveness check costs nothing for ordinary code: it runs only for sections with far branches.

### What didn't work
- The first gate run of the fix (27-pr5-review-gates-uu.sh sqlite3) was stopped after a few minutes when the
  coordinator asked for the merge first; its processes on uu were killed by their working directory.

### What I learned
- The code-size gap: per-function sizes from the image's symbols, before the merge and after it (the merge brought
  CTK-006's RV32 spill-slot coalescing); clang-18 `--target=riscv32 -march=rv32imafc -mabi=ilp32f -O2` with ctk-c's
  headers, `llvm-nm -S`:

| function | ctk-c → RV32 before | after the merge | clang RV32 -O2 | ratio after |
|---|--:|--:|--:|--:|
| sqlite3VdbeExec | 1,136,684 | 200,184 | 39,006 | 5.1 |
| yy_reduce | 43,500 | 43,460 | 9,998 | 4.3 |
| balance_nonroot | 80,324 | 41,092 | (inlined) | – |
| sqlite3Pragma | 78,236 | 38,620 | 16,456 | 2.3 |
| sqlite3Select | 36,100 | 29,388 | 11,478 | 2.6 |
| sqlite3WhereCodeOneLoopStart | 54,976 | 25,608 | 8,882 | 2.9 |
| sqlite3_str_vappendf | 73,236 | 21,844 | 13,010 | 1.7 |
| sqlite3Update | 58,004 | (not in the top 8) | 5,628 | – |
| all text | 3,473,390 | 2,312,148 | 835,930 (sqlite3.c only) | 2.8 |

  sqlite3VdbeExec after the merge: 27,338 machine values, 3,446 spill slots coalesced to 508, a 2,080-byte frame.
  Before, its 3,446 slots made a frame of about 13.8 KB, beyond the 12-bit offsets, so most spill accesses needed
  `li t5; add t5, t5, sp` before the load or store (emit.ts spRef); that is the likely cause of the 1.1 MB (not
  measured instruction by instruction). After the merge the image has no far branch at all
  (`far branches 0`), so SQLite no longer needs the fix; a function over 1 MiB still would.
  Before the merge: 52 far branches in the whole image; calls `{"far":13955,"jal":8088,"cjal":296}`. (The coordinator's 38,998 for
  sqlite3VdbeExec was my misreading of 0x985e; it is 39,006.)

### What was tricky to build
- The far class must not change any size below jal's reach, so that every existing image stays byte-identical:
  the new sizes are decided only where the old long form's jal would have been out of range.

### What warrants a second pair of eyes
- `checkFarScratch`'s successor model: `jalr` without rd is a call (`jalr rs` = `jalr ra, rs`), with rd 0 an
  indirect jump (successors: the function's jump-table labels).

### What should be done in the future
- CTK-014: why sqlite3VdbeExec is 29× clang's (the basic-block scheme's one loop and its 547 locals → spills).

### Code review instructions
- `packages/rv32/src/asm.ts` (`farScratch`, `length`, `farJump`, `checkFarScratch`, `xUse`), `packages/rv32/test/far.test.ts`,
  `apps/wasm/src/backend/rv32/module.ts`.

### Technical details
- N/A

## Step 11: The far-branch fix passes its gates and is committed; the rv32emu campaign

The far-branch fix passed CTK-006's full gate script on the merged tree and is committed. SQLite's speedtest1
(main test set, size 1) now gives the reference's output on rv32emu. The rv32emu campaign for both projects runs on
the merged tree.

### Prompt Context
**User prompt (verbatim):** see Step 1; coordinator's instructions in Step 10 ("Commit the far-branch fix once its
gates pass … Run the rv32emu SQLite/Lua campaign … Report the per-function sizes").
**Assistant interpretation:** Gate, commit, run rv32emu, report sizes.
**Inferred user intent:** SQLite and Lua passing on all three engines.
**Commit (code):** 204f594 — "rv32 asm: branches and jumps beyond jal's ±1 MiB through a scratch register (opt-in);
the RV32 backend uses t5"

### What I did
- `bash …/CTK-006--…/scripts/27-pr5-review-gates-uu.sh sqlite3` from the worktree root (merged tree + the fix):
  `npm test exit 0` (every workspace 0 failures; apps/c 241, packages/rv32 33); spec v1 18830 / v2 27343 passed,
  0 failed on interp, native, native --checked, rv32, rv32-emu; c-testsuite interp 216, native 217, rv32emu 217;
  torture 1455 on interp, native and rv32emu (`27 exit 0`).
- Local check of the fix on SQLite (pre-merge backend, 52 far branches): `speedtest1 --verify --size 1 --memdb
  --testset main` on rv32emu: `TOTAL… 100.033s`, `Verification Hash: 111130
  1e792c9db61996c477b8ab5ce2d690052e8dae74824a430a`, identical to the reference's output (475.6 s wall, 4.7 GB).
- The size table in Step 10 got its post-merge column (sqlite3VdbeExec 200,184 bytes, 5.1× clang's 39,006).
- Started the rv32emu campaign on uu: `realworld.ts all --jobs 4 --engines rv32emu --work ~/ctk-uu/sqlite-rw2
  sqlite lua` (copy `sqlite3`).

### Why
- The coordinator's sequence: gates, commit, campaign.

### What worked
- All gates at baseline on the first run.

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- See Step 12 for the campaign's result.

### Code review instructions
- See Step 10.

### Technical details
- N/A

## Step 12: SQLite and Lua pass on every engine

The rv32emu campaign on the merged tree with the far-branch fix passed every run. SQLite and Lua now pass on the
interpreter, the native engine and rv32emu. Where there is a reference build, the outputs equal it.

### Evidence and commits
- `realworld.ts all --jobs 4 --engines rv32emu --work ~/ctk-uu/sqlite-rw2 sqlite lua` on uu (copy `sqlite3`, tree at
  204f594): `| SQLite + speedtest1 | 3.54.1 | 2 | 4/4 | 5/5 |`, `| Lua 5.4 and its test suite | 5.4.9 | 3 | 33/33 |
  5/35 (30 reference build failed) |` (rv32emu, ref). SQLite on rv32emu, all equal to the reference: memdb-small 504 s,
  file 458 s, known-memory 357 s, known-file 364 s (its database files too). Lua's 27 suite files 49–219 s each
  (file-math, which stopped at 2e9 instructions before, passes with rv32Steps in 182 s); lua-nothrow's hello and
  four benchmarks equal the reference.
- Together with Step 10's run (interp and native on the same manifests):

| project | interp | native | rv32emu | ref |
|---|---|---|---|---|
| SQLite + speedtest1 (speedtest1, sqltest) | 3/3 | 4/4 | 4/4 | 5/5 |
| Lua 5.4.9 (lua, lua-T, lua-nothrow) | 33/33 | 8/8 | 33/33 | 5/5 for lua-nothrow (lua and lua-T have no reference: clang's setjmp) |

- Commits on ctk-011/sqlite-lua (not pushed): 05c4489 (dispatch), 8b7d3e7 (offset fold), 8f13515 (switch
  br_table), cbb0af6 (README), 5f285c1 (scripts, diary), c3c411a (cherry-pick of 50d64e8), bd4f010 (libc),
  62f7197 (manifests), 922de64 (timing script), 2dd1cd0 (diary 9), 1ff34ea (merge of ctk-011/realworld), 3854dce
  (rv32Steps), 204f594 (RV32 far branches), abbdfb5 (diary 10–11), and this step.

### Noteworthy decisions or failures
- rv32emu is faster than the interpreter on Lua's suite (locals.lua 202 s against 519 s; calls 219 against 409).
- The program lua has no reference build. Its oracle is the suite itself; lua-nothrow carries the reference
  comparison and the wasm-clang timing.

### Remaining requirements and next action
- Board (not run, not mine): both programs import WASI file calls the P4 firmware lacks (path_open, fd_seek,
  fd_pread/fd_pwrite, fd_filestat_*, …; wasmrt.c has fd_write, fd_read, proc_exit, args_*, environ_*,
  clock_time_get). The firmware's code arena is 1 MiB: Lua's RV32 image (986,520 bytes) fits, SQLite's (2.77 MB
  after the merge) does not. Lua needs a 1 MB shadow stack; the suite peaks at 32.5 MB of Lua heap (big.lua) without
  `_soft`.
- CTK-014: the RV32 code-size gap (Step 10's table), and ctk-c's 1.3× against clang's wasm32 build on speedtest1
  and 1.7–2.0× on Lua's VM-heavy scripts (Step 9).
- Not done: a shadow-stack guard (a stack overflow runs into static data before it traps); gmtime returning NULL for
  years outside int (files.lua's non-`_port` tests; time.c is shared with QuickJS).

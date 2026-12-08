---
Title: Diary
Ticket: CTK-032-C
Status: active
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T05:50:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary — CTK-032-C (Wasm exception handling, implementation C)

Branch: `ctk-032/c` (worktree `compiler-toolkit-wt/eh-c`), started from `203187b76a1b`.

## 0. The request, verbatim

> You are agent C of a group working on the same feature in separate worktrees. Your ticket is CTK-032-C; create it
> first with `docmgr ticket create-ticket --ticket CTK-032-C --title "Wasm exception handling, implementation C"`.
> Your brief is the CTK-032 ticket's design-doc/01-brief.md in this worktree … Read both, then do the work the brief
> describes in this session: design what you need, implement it, test it as the brief says, and keep your diary and
> friction log as you go. Your branch started from 203187b76a1b; use that commit as the gate's base
> (--base 203187b76a1b). Your time is limited to about 4 hours 0 minutes; commit working states as you reach them …
> When you finish, end with a short summary: what works, what does not, your last commit, and the gate requests you
> made.

## 1. Reading the brief and the landscape (00:20–00:40)

Read `design-doc/01-brief.md` and `design-doc/02-landscape…`. The scope: the final form (3.0) of exception handling —
tag section 13, tag imports/exports, `try_table` with `catch`/`catch_ref`/`catch_all`/`catch_all_ref`, `throw`,
`throw_ref`, `exnref` — in the decoder, validator, interpreter and the x86-64/AArch64 backends. Success: the spec's
`tag`, `throw`, `throw_ref` and `try_table` scripts, pinned by sha256, pass on the interpreter and on both native
backends; every existing check keeps passing.

## 2. Where the spec tests come from (00:40–01:00)

The brief says the EH scripts are not in the pinned spec data and pinning them is part of the work. Findings:

- `apps/wasm/src/spec/data.ts` pins wazero v1.9.0's `spectest/v1` and `spectest/v2` (the 1.0 spec and the 2.0 draft);
  neither has EH.
- The network is reachable from this laptop. wazero has a `spectest/exception-handling/testdata` directory from
  v1.10 or so; I fetched `https://github.com/tetratelabs/wazero/archive/refs/tags/v1.12.0.tar.gz` and its sha256 is
  `81afcc5576db589dda5403f71aa5ae2593222a7ba9671007484bf0ce6e21e7ba` (4279128 bytes, checked with `sha256sum`).
  `wazero-1.12.0/internal/integration_test/spectest/exception-handling/testdata` holds `tag`, `throw`, `throw_ref` and
  `try_table` as `wast2json` JSON plus one `.wasm` per module (40 files), which is exactly what the brief asks for:
  wabt's conversion of the spec's scripts, not someone's rewrite.
- Command counts of the four scripts (`python3` over the JSONs): `tag` 10, `throw` 13, `throw_ref` 15, `try_table` 67.
  New command kind for the runner: `assert_exception` (7 + 7 + 4 of them), and no `assert_return` ever asks for an
  `exnref` value, which keeps the value comparison out of scope.
- `try_table.wast` uses two functions with `return_call`/`return_call_indirect` (tail calls, a different proposal) in
  the same module as the rest of its tests: without them the module does not decode and ~50 commands fail. So the
  engine needs tail calls too, decoded and translated as `call` + `return`.
- The last module of `try_table.wast` uses typed function references (`(tag (param (ref $t)))`, `(ref null $t)`):
  value types 0x63/0x64, i.e. the typed-function-references (GC) proposal, which this engine does not have. 8 commands
  of `try_table` are on that module.
- `tag.wast` has two `assert_unlinkable` cases that turn on *type identity*: a tag whose type is a member of a rec
  group of two identical `(func)`s must not link with a tag whose type is a standalone `(func)`, nor with the other
  member of an equal group. Structural equality alone links all of them.

Decisions (design-doc/01 in this ticket):

- **Features**: a new `WASM_EH` preset (`WASM2` + `exceptionHandling` + `tailCall`), *not* in `WASM2`. Reason:
  `apps/wasm/test/decode.test.ts` asserts that section id 0x0d is malformed with the default features, and the v2
  suite (the 2.0 draft) must refuse a tag section. So all EH decoding is gated on `features.exceptionHandling`.
- **Type identity**: a `FuncType` gets an optional `rec` key (`<index in group>#<the group's types>`) when it comes
  from a rec group; tag linking compares the key with the shape. This is the smallest thing that makes the two
  `assert_unlinkable` cases of `tag.wast` behave.
- **Exceptions in mid**: a new family of `eh.*` ops (`eh.begin`, `eh.arg_i32/i64/ref`, `eh.go`, `eh.pending`,
  `eh.take`, `eh.throw_ref`, `eh.tag_of`, `eh.tag_id`, `eh.get_i32/i64/ref`) whose state is the runtime's
  (`MidEh` in `packages/mid/src/runtime.ts`). An exception is a tag identity and a payload of values; it is
  *pending* while it travels.
- **Unwinding**: an exception crosses frames by *returning*: a throw sets the pending flag and jumps to the innermost
  `try_table`'s dispatch block (or the function's unwind block, which returns dummy results), and after every call the
  translator emits `eh.pending()` and a branch to the handler. This is apps/c's setjmp/longjmp scheme
  (`apps/c/src/lower/sjlj.ts`) generalized — no unwind tables, no landing pads, no frame-pointer chain, works on both
  backends with no backend change. Cost: one load+test+branch per call, and only in modules that use EH
  (`meta.usesEh`), so every module without EH stays byte-for-byte what it was.
- **f32/f64 payload slots** hold the *bits* (the translator reinterprets); `exnref` is a reference type of its own in
  mid (`RefType` gained it), and the native ABI will treat it like the other references (i64-shaped) when the backends
  select these ops.
- **`catch` clause labels** are resolved in the context *outside* the `try_table` (its own label is not counted). I
  first implemented the other reading (the try_table's label is 0) and `throw.0.wasm`, `throw_ref.0.wasm` and
  `try_table.1.wasm` failed validation with `type mismatch`; `try_table.wast`'s `(try_table (catch_ref $e 0) …)` in a
  function whose result is `exnref` settled it (with the other reading that module would be invalid, and it is valid).
- **Tail calls** are translated as `call` then `return`, with the pending check going to the function's unwind block
  rather than to the function's own handler — that is what makes `return-call-in-try-catch` throw: a tail call
  replaces the frame, and the handler goes with it.
- `assert_exception` in the runner: an uncaught exception leaves `invoke()` as a new `WasmException` (not a `Trap`),
  and `assert_exception` asks for exactly that.
- A `(ref $t)` value type (0x63/0x64) in a module decoded with `exceptionHandling` throws `UnsupportedError`, which
  the runner counts as *unsupported*, not as a validity verdict: the engine does not have that proposal.

## 3. Implementation, in order (01:00–03:10)

1. `packages/mid/src/module.ts`: `RefType` gained `exnref`; `ExternKind` and `ImportDesc` gained `tag`;
   `WasmModule.tags`; `CatchClause`; `Instr.catches`; `FuncType.rec`; `Features.exceptionHandling` and `.tailCall`;
   `WASM_EH`; `tagTypes()`; `usesEh()`.
2. `packages/mid/src/opcodes.ts`: the `tag` and `try_table` immediate kinds, the `exceptionHandling` and `tailCall`
   proposals, opcodes 0x08 `throw`, 0x0a `throw_ref`, 0x1f `try_table`, 0x12 `return_call`, 0x13
   `return_call_indirect`.
3. `apps/wasm/src/binary.ts`: section 13 in the order table (between memory and global), gated on the feature; rec
   groups in the type section (flattened, with the `rec` key); the tag attribute byte; import kind 4 (which carries a
   tag *type*, i.e. an attribute byte and then the type index — I got this wrong first and `tag.1.wasm` and
   `try_table.1.wasm` failed with `integer too large`); export kind 4; `exnref` 0x69 in `valType`/`refType`; the
   `try_table` immediate (block type, then the catch clause vector, then a nested body) and 0x63/0x64 as
   unsupported-with-EH.
4. `apps/wasm/src/validate.ts`: tags in the context and `unknown tag N`; a tag's type must have no results
   (`non-empty tag result type`); `throw`, `throw_ref`, `try_table` (clause label types == the tag's parameters plus
   `exnref` for the `_ref` kinds); `return_call`/`return_call_indirect`.
5. `packages/mid/src/ir.ts`: the `eh.*` ops and `ModuleMeta.tags`, `.usesEh`; `packages/mid/src/runtime.ts`: `MidEh`;
   `verify.ts`: their operand types and a `ref` operand kind; `ssa.ts`: a zero of type `exnref`.
6. `apps/wasm/src/translate.ts`: the `try` control frame with its clauses resolved outside, the lazy dispatch block, the
   function's unwind block with dummy results, `throw`/`throw_ref`, `try_table`, tail calls, and the pending check
   after every call/`call_indirect` (only when the module uses EH).
7. `apps/wasm/src/runtime.ts`: `TagInst` (identity: a process-wide number; an imported tag is the exporter's tag),
   `Exn`, `WasmException`, the shared `ehState` (an exception crosses instances: a module throws, its importer
   catches), `Instance.tags`, `Instance.eh` (the `MidEh` methods), tag imports checked by type identity, tag exports,
   and the `invoke()` boundary that turns a still-pending exception into a `WasmException`.
8. `apps/wasm/src/spec/data.ts`: `EH_DATA` (the v1.12.0 archive, sha256 above, its testdata directory, 40 files),
   `ehDir()`, `fetchEhData()`, and `node src/spec/data.ts eh` as the fetch command; the v1/v2 fetch was refactored onto
   the same `archive()`/`extract()` helpers.
9. `apps/wasm/src/spec/runner.ts`: `Suite` = `v1 | v2 | eh`, `FEATURES.eh = WASM_EH`, `assert_exception`, and
   `assert_malformed`/`assert_invalid` counting an `UnsupportedError` as unsupported rather than failed.
   `spec/main.ts`, `native.ts`, `rv32emu.ts`, `rv32board.ts`: the suite type.
10. `packages/backend/src/{rv32,wasm,x64}/…`: a tag import or tag export in a backend that has no tags is an error;
    type-level only (no behaviour change).

Result on the interpreter (`cd apps/wasm && CTK_EH_SPEC_DIR=/tmp/wz/…/testdata node --conditions=ctk-source
--stack-size=4000 src/spec/main.ts eh`):

```
script                              passed  failed skipped   unsup  msg≠      ms
tag                                      8       0       0       0     0       3
throw                                   13       0       0       0     2       8
throw_ref                               15       0       0       0     0       4
try_table                               56       0       2       8     0       8
eh: 92 passed, 0 failed, 2 skipped …, 2 refused with another message
eh: 8 unsupported by this engine …, in 1 scripts
```

The 2 skipped are the text-format `assert_malformed` modules (`try_table.3.wat`, `.4.wat`: no text parser); the 8
unsupported are the typed-function-references module of `try_table.wast` and the commands on it; the 2 message
mismatches are `throw.wast`'s long expected texts (`type mismatch: instruction requires [i32] but stack has []`) for
which this validator says `type mismatch (in function 0)` — the module is refused, which is what the assertion is for.

Commit: `99435b2 wasm: exception handling in the decoder, validator and interpreter`.

## 4. Gate setup (03:10–03:25)

`npm run gate -- link ttmp/2026/12/08/CTK-032-C--…/gate` links one file,
`95-eh-spec.ts`: the `spec-eh` data pin (the `EH_DATA` sha256), the `spec-eh` fetch
(`node apps/wasm/src/spec/data.ts eh`), and the suite `spec/eh-interp` (`npm run spec -- eh` on the interpreter,
`expect: { eh: at(92) }`, engine `eh` so that `g.onRequest(['interp','rv32emu'])` does not keep it out). The file is
numbered 95 so that it loads *after* `90-events.ts` and can add a take row to `test` and `checkpoint` for a suite an
agent's own branch adds — otherwise no event names it and `test` never runs it.

## 5. The gate: four requests to get one green (03:25–04:20)

- **r394** (`test`): `typecheck/apps/c`, `typecheck/apps/workbench` and `typecheck/tools/bench` failed — `apps/c`'s
  lowerer builds a `WasmModule` and `tags` is a new required field (`Property 'tags' is missing …`,
  `apps/c/src/lower/program.ts:318`). Fixed; `apps/workbench` and `tools/bench` were the same error through the
  dependency. `spec/eh-interp` errored: `no x64 host has data:spec-eh` (friction 03:40).
- **r406** (`test`): same data error with the renamed name — the scheduler probes a `data:` need *at submit*, before any
  fetch runs, so a suite whose data set is new to the hosts can never start. Worked around by extracting the EH scripts
  as `eh/` under the *existing* spec root, fetched by the existing `spec` fetch (whose pin is now both archives'
  sha256s), and naming `spec` in the suite.
- **r430** (`test`): `spec/eh-interp` died with `ERR_MODULE_NOT_FOUND … p4/host/serial.ts` and
  `#gate read outside its inputs: apps/wasm/p4/host/serial.ts`: my suite's `inputs.own` was too short (friction 03:45).
  Fixed to the same `['package.json', 'src/**', 'p4/host/**']` the other spec suites declare.
- **r460** (`test`): `spec/eh-interp` **passed** (record: `{"key":"eh","passed":92,"failed":0,"skipped":10}`), and
  `test/apps/wasm` failed on both archs on one test I had not run: `every op of wasm-rv32 is legal, or legalized by a
  pass` — the new `eh.*` ops are translated but RV32 has no implementation, and the test enumerates every op the RV32
  pipeline may see. Fixed by making `compileRv32Image` refuse a module that uses exception handling
  (`UnsupportedError`, the RV32 backend being explicitly out of scope) and listing the `eh.*` ops in that test's
  replaced set with that reason.
- **r580** (`test`, after that fix): **PASS after 6.3 min — 786 items run, 2 already proven.** The whole of
  `test`: `test/packages/mid`, `test/packages/backend`, `test/apps/wasm` on x64 and arm64 (both checks modes),
  the type-checks of apps/c, apps/workbench and tools/bench, `spec/native` and `bench` on both architectures, and
  `spec/eh-interp` (92 passed, 0 failed).

Lesson worth writing down: run a workspace's *whole* test file set locally (`node --test test/*.test.ts`), not only the
new file; two of these four were "green locally, red in the gate" for that reason.

## 6. Final state

- Last commit of this session: `be3f7bb rv32: a module that uses exception handling is unsupported; the legal-op test
  knows the eh ops` (plus this diary commit after it).
- Gate requests: `r394` (fail: type-checks; the data name), `r406` (fail: the data probe), `r430` (fail: the suite's
  inputs), `r460` (fail: `test/apps/wasm`'s RV32 legal-op test), `r580` (**PASS**, 786 items, everything the `test`
  event takes, `spec/eh-interp` included).
- What works: the decoder, validator, translator and interpreter for the final form (tag section, tag imports and
  exports, `exnref`, `try_table` with the four clause kinds, `throw`, `throw_ref`, tail calls), the pinned spec scripts
  green on the interpreter (92 passed, 0 failed, 2 skipped text modules, 8 unsupported typed-function-references
  commands), 10 hand-written interpreter tests in both checks modes, and the gate suite `spec/eh-interp` green.
- What does not: the **native backends** (x86-64, AArch64) do not select the `eh.*` ops; an EH module is unsupported
  there, so success criterion 1 of the brief is met on the interpreter only. design/01-eh-design.md §7 is the design
  for that part (module descriptor tags, ten `ctkw_eh_*` helpers, eleven selection cases, a host-protocol `exception`
  reply) and it is the next step, not something half-done. Also not done: a `v128` in a tag's payload (refused), typed
  function references (unsupported), the legacy EH instructions (the brief's optional stretch — not attempted, reason in
  design §6), the round trip through mid, and the `checkpoint` event (the session ran out; `test` was re-sent after the
  last fix).

## 7. Continuation: the native backends (the design's §7, implemented)

Time box: about 2 h 56 min from 06:25 UTC. Plan, in order: the native backends (brief §1 item 1's other half), then a
`checkpoint`, then the optional legacy-instruction stretch if there is time.

Done, in this order:

1. **The tag in the module descriptor.** `native/runtime.h`: `CTKW_TAG = 4`, `CTKW_TRAP_NULL_EXN = 11` ("null
   exception"), `CTKW_EXNREF = 0x69`, `ctkw_tag { uint32_t id; const ctkw_type *type; uint64_t typeid, reckey; }`,
   `ctkw_tagdecl { uint64_t type, reckey; }`, `ctkw_module.ntags/.tags` (appended after `name`, so every other field's
   offset is unchanged), and `ctkw_instance.tags`.
2. **The runtime's exception state** (`native/runtime.c`): `ctkw_exn { ctkw_tag *tag; uint32_t nargs; uint64_t args[]; }`
   and two thread-locals (`eh_building`, `eh_pending`), with `ctkw_eh_begin/arg/go/pending/take/throw_ref/tag_of/tag_id/
   get_i32/get_i64` and the host's `ctkw_eh_has_pending`/`ctkw_eh_clear`. Exceptions are never freed (an exnref may
   outlive the handler that took it). Instantiation allocates the tag index space (imported tags are the exporter's
   `ctkw_tag`, so identity is kept), links a tag import by `typeid` **and** `reckey` (the rec-group key, so `tag.wast`'s
   two `assert_unlinkable`s behave), and an exception that escapes the start function fails the instantiation.
3. **The descriptor emitter** (`x64/module.ts`, shared by a64): import kind 4 with the type index and the rec key, a
   `ctkw_tagdecl` table for the tag section, and the two new fields at the end of the descriptor. `abi.ts` gained
   `recKey()` (FNV-1a 64 of `FuncType.rec`, 0 for a standalone type) and `TRAP.nullException`.
4. **Selection** (`x64/select.ts`, `a64/select.ts`): thirteen `eh.*` ops, each a `ctkw_eh_*` `rtcall`; `GLOBAL_KIND`
   learned `exnref: 'i64'`. Nothing else in either backend changed — no calling convention, no terminator, no register
   allocator change, as the design predicted.
5. **The host** (`native/host.c`): `invoke` clears the exception state, answers `exception` when one is left pending,
   and clears it after a trap; `ctkw_export` answers tag exports (so `register` and tag imports work).
6. **The runner** (`spec/native.ts`): `assert_exception` expects the `exception` reply; an `UnsupportedError` in the
   `assert_malformed`/`assert_invalid` path (and in the outer catch) counts as *unsupported*, as in the interpreter's
   runner. The interpreter got the same null-exnref trap (`throw_ref` of null traps, "null exception").

Result, `cd apps/wasm && node --conditions=ctk-source --stack-size=4000 src/spec/main.ts eh --native`:

```
script                              passed  failed skipped   unsup  msg≠      ms
tag                                      8       0       0       0     0      184
throw                                   13       0       0       0     2     176
throw_ref                               15       0       0       0     0     227
try_table                               56       0       2       8     0     269
eh: 92 passed, 0 failed, 2 skipped …, 2 refused with another message
eh: 8 unsupported by this engine …, in 1 scripts
```

The same with `--checked` (explicit bounds checks), and the interpreter unchanged. A regression check on the modules
every other suite uses (`--native v1 func table linking call_indirect`) still passes (359 passed, 0 failed).

Commits: `… wasm: exception handling in the native backends …`.

## 8. The optional stretch: the legacy exception instructions (brief §1 item 3)

After the native backends and the `checkpoint` (r617), with about an hour left, I did the stretch: `try` (0x06),
`catch` (0x07), `catch_all` (0x19), `rethrow` (0x09) and `delegate` (0x18) — the pre-3.0 form, which is what clang 18
emits. Checked first that clang does emit it (the probe below), and only then wrote it.

**Decoding and validation.** `try bt` opens a construct like `if`; `catch $tag`, `catch_all` and `delegate l` are clause
markers that end the instruction list they are in (the decoder's `instrs` stops at 0x07/0x18/0x19 as it stops at 0x05
else). `delegate l` *closes* its try, so the decoder consumes the `end` that follows (as a function's own `end` is) and
emits no `end` — that keeps the validator and the translator straightforward: `delegate` pops the try frame like `end`
does. Validation: a `catch` body starts with the tag's parameters on the stack; `rethrow l` counts *catch* frames only
(`unknown label l`); `delegate l` resolves its label outside the try and requires a try or the function; a `try` with no
clause is `type mismatch`.

**Translation.** Same machinery as `try_table`: a lazy dispatch block for the legacy try, one block per catch clause whose
parameters are [the tag's parameters, `exnref`] — the clause body sees the parameters (as Wasm says) and the exception
stays as the block's last parameter for `rethrow`. The dispatch compares the tag, enters the clause with the payload read
from the exception plus the exception, and a `catch_all` clause ends the chain; nothing matching, the exception goes to
the handler outside the try. `rethrow l`: `eh.throw_ref` of the l-th enclosing catch's exception, then a jump to the
handler outside *that* try. `delegate l`: the try gets no dispatch at all — `handlerFrom` follows `f.delegate` when it
looks for the handler of a throw or a call check inside the body, so a delegated try's exceptions land on its
delegate's dispatch (or leave the function).

Two bugs found by the tests, both worth knowing: (1) `handlerFrom` started *below* the delegate frame
(`indexOf(f.delegate) - 1`), so a delegate went out of the function instead of to the outer try's handler — the
`delegate` test's "outer" case caught it; (2) the clause body's stack must be the tag's parameters *only*, not the
`exnref` too: pushing every block parameter left the exception on the Wasm stack and the function returned it (an `Exn`
object) instead of the payload.

Tests (`apps/wasm/test/eh.test.ts`, both checks modes): legacy `try`/`catch` with the tag compared and the clause body
running, `catch_all`, a tag that is not the clause's (the exception leaves), the try's own value when nothing throws, the
tag's parameters on the clause's stack, `rethrow 0` caught by an outer try, `rethrow 0` with no catch around it invalid,
`delegate 0` to an outer try, and `delegate 0` out of the function. `apps/wasm/test/native.test.ts`'s script grew a
legacy `try`/`catch` function, so the compiled engine runs the form too. All green: 14/14 of `eh.test.ts` in both modes,
18/18 of `native.test.ts`.

**What the real-world builds still need — a finding, not a guess.** I compiled a four-line setjmp/longjmp probe the way
the reference compiler does (`clang-18 --target=wasm32-wasip1 --sysroot=…/sysroot -O1 -mllvm -wasm-enable-sjlj`, linked
by rust-lld) and decoded the result. It does have the **tag section** and `try`/`catch` — and it also imports
`env.malloc`, `env.saveSetjmp`, `env.getTempRet0`, `env.testSetjmp`, `env.free` and `env.__wasm_longjmp`. Those six are
emscripten's JavaScript SJLJ runtime, not wasi-libc: neither `compiler-rt-18.1.8/builtins` (145 objects) nor the
reference sysroot's `libc.a` has a `setjmp`/`longjmp`/`saveSetjmp` definition (`ar t … | grep -i jmp` finds nothing), and
the reference build links no `libsetjmp`. So the tag section and the legacy instructions are necessary but, by this
probe, not sufficient for the Lua/xz/MicroPython reference builds: an engine that runs them needs a host that provides
those six functions (which is emscripten's `library_sjlj.js` logic: a per-thread table of setjmp buffers with their
frames). I did not implement that, and I did not touch the realworld manifests' reference counts
(`.gate.d/36-suites-realworld.ts`: Lua `ref: 5`, xz `ref: 4`, MicroPython `ref: 2`), which stay as they are until
someone checks it against a full reference build and a host for those imports.

The exact commands of the probe, for the next person:

```
clang-18 --target=wasm32-wasip1 --sysroot=$CTK_THIRD_PARTY/ctk-c-libc-ref-*/sysroot -O1 -mllvm -wasm-enable-sjlj -c sjlj.c -o sjlj.o
rust-lld -flavor wasm --no-entry --export=run --export=__heap_base --allow-undefined -o sjlj.wasm sjlj.o
llvm-objdump-18 -d sjlj.o          # try at 0x8e, catch 0 at 0x96
```

## 9. The checkpoint's other suites (r617), read carefully

`status r617` listed failures in three suites I had never run locally, and they looked alarming right after a native
backend change. They are not mine:

- `realworld/lua … ref/lua/hello …`: `reference build failed: the native engine on the reference: malformed section id`
  — the tag section, which the reference (clang) build of Lua has and `WASM2` (correctly) still refuses. That is
  design-doc/02 §6's finding, unchanged by this branch.
- `corpus/torture …`: `compile error: unsupported: … nested functions are not supported`, and one parse error — ctk-c's
  own limits (`error: other: … expected ';' after expression before 'x'`).
- `corpus/c-testsuite native/00219`: same class (a corpus entry ctk-c refuses).

Both corpora and the realworld ladder declare `failuresAllowed` ("… the pass counts are the gate"),
so a failure there is a known gap, not a gate failure, as long as the pass count holds. I did not verify the pass counts
against the base commit — that is the coordinator's `checkpoint` on `203187b76a1b` to compare with, and I say so here
rather than claim these suites are green.

Final `test` request on the legacy commit: **r672 PASS after 9.6 min, 792 items run** — the whole `test` event on the
tree with the native backends and the legacy instructions: packages mid/backend, apps/wasm x64+arm64 both checks modes,
the three type-checks, `spec/native` and `bench` on both architectures, and the three exception-handling suites
(`spec/eh-interp`, `spec/eh-native`, `spec/eh-native-checked`).

`checkpoint` r617 (on the native-backend commit, before the legacy work) was still running its realworld/corpus
programs when the session ended; its failing items are the allowed, pre-existing ones of §9 above. `npm run gate -- wait
r617` gets its verdict.

## 10. Report turn: the gate-use review, and a correction

The implementation turns' feedback on how I used the gate (7 requests: 6 `test`, 1 `checkpoint`; 2 pass, 2 fail, 3
none/superseded) came with a reviewer's findings. This turn changes no code; it wrote three documents and corrected one
statement.

**Correction to §9 above.** §9 says `r617` "was still running its realworld/corpus programs when the session ended". My
last observation of it was a `status` snapshot (`ACTIVE … 3287 items run, 29 still owed`) a few minutes before I wrote
that; I never asked again, so it is a snapshot reported as a fact about the session's end. The record says it ended at
about 06:38:53, which I do not dispute. The command I should have run is `npm run gate -- wait r617`; I am leaving §9 as
written (a diary is not rewritten) and recording the correction here.

What the turn produced, all in this ticket:

- `various/gate-review-response.md` — finding by finding: agreement or dispute, the evidence from this session, and what
  the gate or its docs should have said. The short answer: I agree with all four "gate's fault" problems and with five of
  the six things the review says I should change; the one correction is the amount of time left when I stopped (~25
  minutes to the continuation's 09:21 UTC end, not 2.6 h — but the substantive point stands: I should have `--detach`ed
  a `checkpoint` of the final state, and should have checkpointed the interpreter milestone at `r580`).
- `various/gate-friction.md` — completed with three entries met during the implementation turn and logged late, each
  marked "(added in the report turn)": the linked script's relative-import depth (`05:28`), no failure detail through the
  CLI and the ssh it drove (`08:4x`, the isolation finding), and `status` being a snapshot with no pointer to `wait`
  (`08:4x`).
- `various/gate-friction-summary.md` — the five changes that would have helped most, ranked by cost: a fetch creating its
  own data (the scheduler probe bug, ~40 min and two request items); `npm run gate -- log ID` and failure detail in the
  verdict (~15 min, five ssh round trips — and it is what would have kept me out of `server.log`); `status`/`ledger`
  saying "allowed" and a `--help`-worthy `wait` hint (~25 min, one phantom regression, one wrong sentence in a summary);
  documented ticket-script numbering/imports/`inputs` (~25 min, one wasted request item); and a single-suite,
  single-host request as a middle gear between a hand run and an event (~18 hand spec runs).

Also owed, from the workaround in finding 1 of that summary: point `ehDir()` back at
`join(thirdParty(), EH_DATA.name)` once a fetch name is schedulable, name `wasm-spectest-eh-wazero-1.12.0` in the suite's
`fetch` again, and pin it (the exception-handling scripts currently live as `eh/` under the v1/v2 spec data's root, which
is a change to a committed data set's layout that I would rather not leave).

---
Title: 'Diary: packages/rv32 (encoder, emulator, images)'
Ticket: CTK-007
Status: active
Topics:
    - compiler
    - wasm
    - riscv
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T22:30:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: packages/rv32 (encoder, emulator, images)

The diary of the `packages/rv32` stream of CTK-007: the RV32 encoder (RVC and relaxation, byte-identical to GNU `as` +
`ld`), decoder, emulator, code-image writer and, if it fits, the P4 cycle model, as one TypeScript workspace package
for the Wasm compiler's RV32 backend. Worktree `compiler-toolkit-wt/rv32-pkg`, branch `ctk-007/rv32-pkg` (base
`9862ad3`). Steps are chronological.

## Step 1: The brief, the sources, and the plan for the package

I was started as a subagent of the main CTK-007 agent to build `packages/rv32` in parallel with three other streams
(the x86-64 backend on `ctk-006/wasm`, RV32 legalization in `apps/wasm`, the P4 firmware). I read the ticket's design
doc (sections 2, 3, 5, 6), the monorepo's `AGENTS.md`, the toolkit package's layout, and every source I am to port, and
fixed the package's shape before writing code.

The main decision: the encoder's input is one record per GNU `as` source line (mnemonic plus operands, pseudo
instructions included), not a machine IR. GNU `as` picks the compressed form from the printed text (`ret` becomes
`c.jr ra` but `jalr zero, 0(ra)` stays 32-bit, GBRV-006 §8.1), so "byte-identical to `as`" is only well defined for a
given text. The package therefore also prints its input as `as` source, and the acceptance test assembles that text
with the real tools and compares bytes.

### Prompt Context
**User prompt (verbatim):** the user's words, as the main agent relayed them for this stream:
1. "I want to build a competitive with wazero WASM to riscv32 compiler, using our toolkit. How?"
2. "let's plan out a riscv32 backend too, which we can then implement once we are satisfied with our performance"
3. "can we start work in parallel?"
4. "make sure the subagents keep diaries as well."

**Assistant interpretation:** Build the R2 piece of the plan that does not depend on the compiler: a private workspace
package `@go-go-golems/rv32` with ISA tables, an encoder with RVC and relaxation that matches GNU `as` + `ld` byte for
byte, a decoder/disassembler, an RV32IMFC emulator with exact F, hooks and counters, a code-image writer and loader, and
the P4 cycle model if it fits; test the emulator with gcc-compiled C and libgcc's soft-float double routines.
**Inferred user intent:** Have the RV32 machinery ready and trusted when the backend work starts, so that the Wasm
backend only has to select, allocate and lay out code; and answer early whether libgcc's f64 routines satisfy Wasm's NaN
rules (design §10).
**Commit (code):** N/A (reading and planning).

### What I did
- Read `design-doc/01-design-an-rv32-backend-for-the-wasm-compiler-measured-on-the-esp32-p4.md`, the root `AGENTS.md`,
  `packages/toolkit/package.json` and its three tsconfigs.
- Read the sources to port: gb-riscv32 `compiler/rv32/isa.js` (179 lines), `encode.js` (468), `rvc.js` (193); GBRV-006
  design §3.1, §3.3, §8 and `scripts/02-encode-sweep.js`; Typed's `rv32-interp.ts` (400 lines, `git show
  ctk-005/typed:apps/typed/src/backend/rv32-interp.ts`). Listed the cost model (`costmodel/`, 1,823 lines over 12
  files) for later.
- Checked the toolchain: `source ~/esp/esp-idf-5.4.2/export.sh` gives `riscv32-esp-elf-as` = GNU assembler
  (crosstool-NG esp-14.2.0_20241119) 2.43.1 and gcc 14.2.0; libgcc for the ABI is
  `.../lib/gcc/riscv32-esp-elf/14.2.0/rv32imafc_zicsr_zifencei/ilp32f/libgcc.a`. node is v24.18.0.

### Why
- One record per `as` line keeps the GBRV-006 method (replay the tools' three stages: `as`'s per-line form, gas's
  branch relaxation per section, `ld`'s call relaxation and alignment deletion) and makes the corpus test exact.
- The emulator executes 32-bit words only and expands RVC through the decoder (a 64 K-entry table filled lazily), so
  the RV32IMF core stays Typed's tested code.

### What worked
- Everything needed is on the machine: the sources, the toolchain, libgcc for `ilp32f`.

### What didn't work
- N/A.

### What I learned
- gb-riscv32's encoder takes a MIR (`bcc`, `la`, `lahi`, `callr`) and relies on the printer `hir/ours/asm.js` for the
  text; the package cannot keep that coupling, hence the `as`-line records.
- The design doc says libgcc's soft-fp "propagates a NaN operand's payload"; RISC-V's `sfp-machine.h` (as I remember
  it) returns the canonical NaN instead. The soft-float test will record what the routines actually return.

### What was tricky to build
- N/A (no code yet).

### What warrants a second pair of eyes
- The choice of `as`-line records as the encoder's input (pseudo instructions are distinct ops: `ret` is not
  `jalr zero, 0(ra)`). The Wasm backend must emit the pseudo forms to get the compressed encodings.

### What should be done in the future
- N/A.

### Code review instructions
- N/A.

### Technical details
- Package plan: `src/isa.ts` (registers, the op table: format, match bits, `as` operand syntax), `src/encode.ts`
  (32-bit and RVC encodings, `as`'s form choice per line), `src/asm.ts` (sections, gas's branch layout, ld's call
  relaxation, relocations, the `as` printer), `src/decode.ts` (decoder, RVC expansion, disassembler), `src/f32.ts`
  (exact binary32), `src/emu.ts` (machine, regions, hooks, counters), `src/image.ts` (container, CRC32, loader);
  `tools/` for the comparisons against the toolchain; `test/` for `node --test`.

## Step 2: The package and the encoder, byte-identical to GNU as + ld on a 706,000-instruction corpus

I created the workspace package `@go-go-golems/rv32` and ported gb-riscv32's encoder into it: the ISA tables
(`src/isa.ts`), the compressed encodings and `as`'s per-line choice (`src/rvc.ts`, from `rvc.js`), the three-stage
layout (`src/asm.ts`, from `encode.js`) and a printer of the same input as `as` source (`src/print.ts`). The corpus
(`test/corpus.ts`) and the comparison tool (`tools/gas-check.ts`) assemble and link every unit with ESP-IDF's tools and
compare bytes. After one fix (`li` into x0), all 256 units are identical; their CRCs are recorded so that `npm test`
checks the encoder without the toolchain.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Milestones 1 and 2 of the brief: the package, ISA tables and the encoder, accepted by
byte equality with GNU `as` + `ld` on a generated corpus.
**Inferred user intent:** An encoder the Wasm backend can trust as much as the toolchain, without running it.
**Commit (code):** see the commit after this entry — "CTK-007 rv32: the package, ISA tables, encoder with RVC and
relaxation, byte-identical to GNU as + ld".

### What I did
- `packages/rv32/package.json` (private, `ctk-source` → `src/index.ts`, no dependencies), `tsconfig.json` (src, test,
  tools, node types) and `tsconfig.src.json` (src alone, `types: []`, so a node API in `src/` is a type error). `npm
  install` at the root linked the workspace (`package-lock.json` changed by the new entry only).
- `src/isa.ts`: register names, 75 base instructions (RV32I, M, F, Zicsr, fence/fence.i/ecall/ebreak) with format,
  match/mask and `as` syntax; 40 pseudo instructions; branch aliases; `encode32`.
- `src/rvc.ts`: RVC encodings incl. RV32FC (`c.flw`, `c.fsw`, `c.flwsp`, `c.fswsp`), `c.jalr`, `c.unimp`; `expand`
  (pseudo to base) and `form` (the entry `as` takes, in riscv-opc.c's order).
- `src/asm.ts`: `assemble(funcs, { base, syms, rvc, maxAlign })`. Input: functions of `as` lines and labels, jump
  tables. Items: FIX, BR (branches, `j`, `jal label`, `jal rd, label`), CALL (`call`, `tail`), ABS (`lla`, `%hi`/`%lo`
  on lui/addi/loads/stores). Output: bytes, symbols, labels, relocations by symbol (`call`, `hi20`, `lo12_i`, `lo12_s`,
  `pcrel`, `abs32`; `sym: null` for the code's own addresses), unresolved externals, statistics, `baseFree`.
- `test/corpus.ts`: sweep (every address-independent line over edge registers x0/ra/sp/s0/s1/a0/a5/a6/t6, f0/f1/f8/
  f9/f10/f15/f16/f31 and edge immediates, rvc and norvc), branch (11 branch/jump kinds, targets at ±(256, 2048, 4096)
  ± 10 bytes, forward and backward, rvc and norvc), call (call/tail of an external at ±(2042, 2044, 1 MiB) ± 8 bytes
  around c.jal's and jal's reach with ld's 4-byte margin), fuzz (180 units of 1-4 random functions with branches, calls
  between them and of externals in c.jal/jal reach and beyond, jump tables, `lla`, `%hi`/`%lo`).
- `tools/gas-check.ts`: prints, runs `riscv32-esp-elf-as -march=rv32imafc_zicsr_zifencei -mabi=ilp32f`, `ld` (with
  `--no-relax` for norvc), `objcopy -O binary -j .text`, compares, and records GNU's size and CRC per unit in
  `test/fixtures/gas-corpus.json`. `test/encode.test.ts` checks the corpus against it and the contract on small cases.

### Why
- Records of `as` lines rather than a MIR: Step 1. The printer makes the comparison exact and doubles as a listing.
- The fixture holds GNU's results, not ours, so the unit test fails when our encoder departs from the toolchain.

### What worked
- `node --conditions=ctk-source tools/gas-check.ts`: `GNU assembler (crosstool-NG esp-14.2.0_20241119) 2.43.1`,
  `256 units, 705948 instructions (91143 compressed), 2648856 bytes, calls far/jal/c.jal 643/498/488: 0 differ`.
- Calls between functions of one unit, tail calls, jump tables, `lla` and `%hi`/`%lo` match too; GBRV-006 had
  checked only calls of absolute symbols (its §8.7), so the trip model of `ldLayout` is now confirmed for both.
- `node --conditions=ctk-source --test test/encode.test.ts`: 4 pass, 0 fail (the corpus in 1.3 s).

### What didn't work
- First run on the sweep: `sweep: DIFFER at +0x43420 (ours 281240 bytes, as/ld 281256)` and `sweep-norvc: DIFFER at
  +0x4407c (ours 284888 bytes, as/ld 284924)`, in `sw_li`. objdump of GNU's bytes: `lui zero,0x1` followed by
  `0001 c.addi zero,0`. Cause: tc-riscv.c `load_const` emits the `addi` when the low part is non-zero *or the register
  holding the high part is x0*; with `rd = zero` the `lui` writes x0, so the `addi zero, zero, 0` (c.nop) is emitted.
  gb-riscv32's rvc.js tested `li` only with rd != zero. Fixed in `expand` and `li` (`hiReg`); 0 differ after.
- The objdump excerpt in gas-check's failure report printed nothing (my line filter); I disassembled by hand. Not
  fixed, since nothing differs now.

### What I learned
- The sweep includes rd = x0 for every form (GBRV-006's did not); only `li` behaved differently there.
- `fadd.s` etc. without a rounding operand encode rm = 7 (dyn), as do `fsqrt.s`, `fcvt.w.s`, `fcvt.s.w`: the Wasm
  backend must write `rne` explicitly (design §4.4).

### What was tricky to build
- Keeping the GNU semantics of the written form in the record: `jal label` (c.jal-able) versus `jal rd, label`
  (always 4 bytes), and `jalr rs` (c.jalr) versus `jalr rd, imm(rs)`, are told apart by whether `rd` is present.
- Single-source pseudo instructions keep their register in `rs1` (`neg rd, rs1` is `sub rd, zero, rs1`), so the
  printer and the expansion agree without per-op field mapping.

### What warrants a second pair of eyes
- `asm.ts` encodes a call of an unresolved external as auipc/jalr with offset 0 and never relaxes it; a loader must
  patch every `call` relocation. The image loader (later step) does.
- The corpus does not contain `.balign` inside a function (loop-head alignment, design §4.7): not modelled; such a
  directive would need R_RISCV_ALIGN handling in both gas's and ld's stages.

### What should be done in the future
- Loop-head alignment, if the cycle model says it pays: model `.balign` inside functions.

### Code review instructions
- Start with `src/rvc.ts` `form` and `expand`, then `src/asm.ts` (`gasLayout`, `ldLayout`, the emit loop).
- `cd packages/rv32 && node --conditions=ctk-source tools/gas-check.ts` (needs the ESP-IDF toolchain; 9 s);
  `npm test` without it.

### Technical details
- Units are linked at 0x48000000 with `.text : { *(.text .text.*) . = ALIGN(4); *(.rodata .rodata.*) }`; each
  function is `.section .text.<name>` opened by `.balign 4`; externals are absolute symbols in the linker script.

## Step 3: The decoder and disassembler, identical to objdump on 706,324 lines

I wrote `src/decode.ts`: 32-bit decoding from the op table, the RVC decoder that names a compressed instruction and
expands it to the 32-bit instruction it stands for (what the emulator will execute), and a disassembler whose text
follows `objdump -d -M no-aliases`. `tools/gas-check.ts` now also disassembles GNU's bytes of every corpus unit with
both and compares the text: after three naming fixes, every code line is identical.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Milestone 3: a decoder and disassembler, RVC included, for listings and the emulator.
**Inferred user intent:** Readable listings of compiled Wasm code, and one RVC expansion shared by the emulator.
**Commit (code):** see the commit after this entry — "CTK-007 rv32: decoder, RVC expansion and disassembler,
identical to objdump -M no-aliases".

### What I did
- `decode32`, `decodeC` (name + expansion), `expandC`, `decodeAt`, `format`, `disasm`.
- gas-check: `objdump -d -M no-aliases t.elf` per unit, our `disasm` of the same bytes, compared after stripping
  objdump's `<symbol>` and `#` comments; stops at the first jump table (data).
- `test/decode.test.ts`: every sweep line (rvc and norvc) decodes to its base instruction (up to the equivalences RVC
  uses: c.mv is `add rd, zero, rs`, commutative sources); all 65,536 halfwords: 37,015 legal ones expand to decodable
  32-bit instructions; a disassembly listing.

### Why
- Expanding RVC to 32-bit words lets the emulator keep a single execution path (Typed's), and the objdump comparison
  checks the expansion's fields for every compressed form the encoder produces.

### What worked
- `node --conditions=ctk-source tools/gas-check.ts --no-write`: `disassembler: 706324 lines against objdump -M
  no-aliases, 0 differ`; encoder still `256 units ... 0 differ`.
- `node --conditions=ctk-source --test test/decode.test.ts`: pass 3, fail 0.

### What didn't work
- First objdump comparison (sweep): 13 lines, e.g. `objdump "c.addi	zero,0", ours "c.nop"` and `objdump "unimp", ours
  "csrrw	zero,cycle,zero"`: objdump's no-aliases mode prints c.nop as `c.addi zero,0` (c.nop is an alias entry) and
  0xc0001073 as `unimp` (not an alias). Renamed.
- Whole corpus: 13,494 lines like `objdump "c.beqz	s0,480000f4", ours "c.beqz	s0,0x480000f4"`: with an ELF's symbols
  objdump prints targets as bare hex. Normalized in the tool (our `disasm` keeps `0x`, as objdump does on raw binaries).
- Then 626 lines in jump tables, e.g. `objdump "c.slli	sp,0x3c", ours ".insn 2, 0x1172"`: data decoded as code, and
  objdump decodes RV64's c.slli with shamt >= 32 even for rv32. The comparison stops at the first table; our decoder
  keeps those reserved on RV32. `.insn` now uses a tab, as objdump.
- My first guess for the number of legal halfwords (> 40,000) was wrong: `AssertionError [ERR_ASSERTION]: 37015
  legal`. 37,015 is right for RV32C + RV32FC without Zcb; the test asserts it exactly.

### What I learned
- objdump's register and immediate conventions: shift amounts and lui/auipc values in hex, other immediates decimal,
  `rm` printed only when not dyn.

### What was tricky to build
- The RVC immediate scrambles (c.j/c.jal, c.beqz, c.addi16sp, c.addi4spn, the sp-relative forms); the objdump
  comparison covers every one the encoder emits.

### What warrants a second pair of eyes
- HINT encodings (c.addi with imm 0, c.li/c.lui/c.mv/c.slli with rd = 0) decode as their plain expansions: they
  execute as no-ops on writes to x0, which matches the spec's HINT semantics.

### What should be done in the future
- N/A.

### Code review instructions
- `src/decode.ts` `decodeC`; `node --conditions=ctk-source tools/gas-check.ts` (21 s with objdump).

### Technical details
- `decodeAt` returns the expansion's fields with `size: 2` and `name: 'c.…'`; `c.unimp` (0x0000) decodes with op
  `unimp` and expands to 0 (illegal), which the emulator faults on.

## Step 4: The emulator, checked against gcc-compiled C and libgcc's soft-float: libgcc's f64 NaNs satisfy Wasm

I ported Typed's interpreter into `src/f32.ts` (exact binary32 through BigInt, every rounding mode, flags) and
`src/emu.ts` (a `Machine` with memory regions and permissions, hooks at addresses, ecall/ebreak handlers, CSRs,
counters, optional ilp32f checks, and a per-step record for a timing layer). RVC executes through the decoder's
expansion, cached in a shared 64 K table. Four C programs compiled by ESP-IDF's gcc -O2 and linked with libgcc run in
the emulator with the same results as on the host, and libgcc's soft-float routines, called directly, give JavaScript's
doubles bit for bit. Every NaN they make from arithmetic is the positive canonical NaN, which satisfies Wasm.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Milestone 4: the RV32IMFC emulator with exact F, RVC, regions, hooks and counters,
tested with gcc-compiled C against the host, and libgcc's soft-float double routines against JavaScript doubles,
NaN behaviour recorded (design §10's open question).
**Inferred user intent:** An emulator that the spec suite can trust as the third engine, and an early answer on
whether f64 can be libgcc calls without wrappers.
**Commit (code):** see the commit after this entry — "CTK-007 rv32: emulator (RV32IMFC, exact binary32, hooks,
regions, counters), tested on gcc-compiled C and libgcc soft-float".

### What I did
- `src/f32.ts`: Typed's binary32 functions with types; `takeFlags()` instead of a shared variable.
- `src/emu.ts`: `Machine` (`map`, `hook`, `ret`, `onEcall`, `onEbreak`, `onCsr`, `step`, `run`, `call`, host
  `read`/`write`); `mulh*` without BigInt; cycle/instret CSRs read the instruction count; `checks` verifies sp
  alignment, ra and callee-saved x and f registers at every return.
- `test/c/`: `rt.h` (emit() is `ecall` with a7 = 1 on RV32, printf on the host; memcpy/memset), `int.c`, `float.c`,
  `double.c`, `softfloat.c` (references 26 libgcc routines). `tools/build-fixtures.ts` builds each with
  `riscv32-esp-elf-gcc -O2 -march=rv32imafc_zicsr_zifencei -mabi=ilp32f -ffp-contract=off -fno-math-errno -nostdlib
  -ffreestanding -fno-pic ... -lgcc` linked at 0x48000000, and with host `cc -O2 -ffp-contract=off -fno-math-errno`;
  writes `test/fixtures/c/<name>.{bin,json,out}`.
- Tests: `test/emu.test.ts` (the three programs against the host, with checks on; hooks, ecall, ebreak, faults),
  `test/softfloat.test.ts`, `test/f32.test.ts`.

### Why
- Fixtures instead of compiling during `npm test`: the tests run without the toolchain; the tool rebuilds them.
- `-ffp-contract=off` on both sides: otherwise gcc contracts `a*b+c` into fmadd.s on RV32 and not on x86-64 (and Wasm
  forbids the contraction anyway). `fmaf` is still tested, through `__builtin_fmaf` (fmadd.s against glibc's fmaf).
- NaNs are canonicalized in the C programs' output because x86 makes the negative default NaN (0xffc00000) where
  RISC-V makes the positive one; NaNs are tested directly in `f32.test.ts` and `softfloat.test.ts`.

### What worked
- `int.c` (361,534 instructions, 245,167 compressed, 2,524 values incl. 64-bit `/` and `%` through `__udivdi3` etc.),
  `float.c` (102,041 instructions, 11,367 values: +, -, *, /, fmin, fmax, copysign, compares, fmadd, sqrt, conversions
  on 25 edge values and random ones) and `double.c` (8,599,611 instructions, 944 values: n-body, Mandelbrot,
  conversions, all through libgcc): every value equals the host's, with the ilp32f checks on.
- `softfloat.test.ts`: `__adddf3`/`__subdf3`/`__muldf3`/`__divdf3` on 2,147 operand pairs each (43 edge values
  squared plus random) equal JavaScript's results bit for bit; the 7 comparisons order as JavaScript on 60×60 pairs;
  conversions (`__fixdfsi`, `__fixunsdfsi`, `__fixdfdi`, `__fixunsdfdi`, `__floatsidf`, `__floatunsidf`,
  `__floatdidf`, `__floatundidf`, `__truncdfsf2`, `__extendsfdf2`, `__negdf2`) exact in range; 64-bit division equals
  BigInt.
- `npm test` in `packages/rv32`: 18 tests, pass 18, fail 0 (2.7 s).

### What didn't work
- `node --conditions=ctk-source tools/build-fixtures.ts`: `float.c:(.text.startup+0x2d8): undefined reference to
  'sqrtf'` — gcc keeps a call to `sqrtf` for errno on negative operands; fixed with `-fno-math-errno` (both builds).
  `double.c` used `__builtin_sqrt`, which needs libm's `sqrt` without D: replaced by a Newton iteration in the C.
- First emulator run: all three programs' values matched, but my counter assertion failed
  (`{"insts":361534,...,"calls":2284,"returns":2285,...}`): the final return to the host has no matching call.
- Soft-float test, test bugs: `__fixunsdfsi(0)` `actual: 0, expected: -0` (`Math.trunc(-0.5)` is -0 under strict
  equality; now `>>> 0`); call-count thresholds guessed too high (`8588 calls`); and `Wasm NaN rule violations: 3`
  from `__extendsfdf2` because I passed no operand to the classifier, so non-canonical NaN inputs were judged by the
  canonical rule. With the operand's class passed, 0 violations.

### What I learned
- **libgcc's NaNs (design §10):** every NaN that `__adddf3`, `__subdf3`, `__muldf3`, `__divdf3` return is
  `0x7ff8000000000000`, whatever the operands' payloads and signs (inputs included 0x7ff8000000000001,
  0x7ffc000000000123, sNaN 0x7ff0000000000001 and 0xfff4000000000000, -canonical). The design doc's assumption that
  libgcc "propagates a NaN operand's payload" is wrong for RISC-V (`_FP_CHOOSENAN` gives the canonical NaN), and the
  result is better for Wasm: the positive canonical NaN satisfies both of Wasm's rules (canonical when the operands
  are canonical or not NaN, arithmetic otherwise). `__truncdfsf2` (f32.demote) returns `0x7fc00000` for every NaN,
  also conforming. `__extendsfdf2` (f64.promote) keeps the payload and the sign and quiets it (0x7f800001 →
  0x7ff8000020000000, 0xffc00000 → 0xfff8000000000000): conforming too (canonical in → canonical out, else quiet).
  So no wrappers are needed for f64 arithmetic NaNs; `neg`, `abs`, `copysign` stay inline bit operations.
- **Out-of-range conversions saturate, and NaN follows its sign:** `__fixdfsi` gives 2147483647 for +big and for a
  positive NaN, -2147483648 for -big and a negative NaN; `__fixunsdfsi` gives 0 for negative values and negative NaNs,
  4294967295 for +big and positive NaNs (same pattern for the 64-bit ones). Wasm's trapping conversions check the range
  before calling; `trunc_sat` needs an explicit NaN → 0 (legalization must not rely on libgcc for NaN).
- The routines read `frm` and set `fflags` through CSR instructions (soft-fp's `FP_INIT_ROUNDMODE`,
  `FP_HANDLE_EXCEPTIONS`): the emulator's CSR support is exercised by every call.

### What was tricky to build
- Calling C from the host: `call` sets ra to 0xfffffffc, an address no region contains, and `run` stops when the pc
  reaches it; with checks on, `call` pushes the frame the final `ret` pops.
- Binding an external in the hook test: the `call` relocation's auipc/jalr pair is patched as a loader would (the image
  loader in the next step does it generally).

### What warrants a second pair of eyes
- `Machine.step` charges `misaligned` but executes misaligned accesses (DataView). Whether the P4 traps or handles them
  is a board question; the counter makes them visible.
- The F arithmetic is BigInt-exact and slow (double.c's 8.6 M instructions take ~0.9 s, but f32-heavy code will be
  slower); a fast path for RNE with normal results is possible (`f32.test.ts`'s Math.fround reference would check it).

### What should be done in the future
- An RNE fast path in `f32.ts` if f32 benchmarks are slow in the emulator.
- `sqrt` for f64 needs libm (or a runtime routine) on the P4: libgcc has none.

### Code review instructions
- `src/emu.ts` `step` and `call`; `test/softfloat.test.ts`.
- `cd packages/rv32 && npm test`; rebuild the fixtures with `node --conditions=ctk-source tools/build-fixtures.ts`.

### Technical details
- ilp32f: a double argument takes a GPR pair (a0 low, a1 high), a float `fa0`; `__extendsfdf2` takes fa0 and returns
  a0/a1, `__truncdfsf2` the reverse.
- Fixture sizes: int 5,732 bytes, float 880, double 12,740, softfloat 14,600 (images); outputs 10 KB, 45 KB, 4 KB.

## Step 5: Code images: writer, reader, relocator and the emulator's loader

I wrote `src/image.ts`, the container of design §5 / GBRV-006 §3.3 without the Game Boy fields: an 80-byte header
(magic `RV32IMG1`, version, ABI hash, flags, link base, section offsets, CRC32 of everything after the header), the
code encoded for the link base, a symbol table, the externs, relocations by symbol, a string table and an opaque
metadata blob. `relocate` patches the code for a load address and bound externals; `loadImage` does that into a
`Machine`. The tests passed on the first run.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Milestone 5: a writer and an emulator-side loader for a generic code-image container
(magic, version, ABI hash, CRC32, code for a fixed `link_base`, relocations by symbol, an opaque metadata blob).
**Inferred user intent:** One format that the host compiler (and later QuickJS on the P4) writes and the firmware
loader reads, with the Wasm metadata layered on top later.
**Commit (code):** see the commit after this entry — "CTK-007 rv32: code images (writer, reader, relocator, emulator
loader)".

### What I did
- `writeImage`, `imageOf(assembled, { abiHash, meta })`, `readImage` (magic, version, header size, bounds of every
  section, CRC, relocation kinds and extern indexes, relocations inside the code), `relocate`, `loadImage`,
  `abiHash(items)` (CRC32 of the items joined by newlines), `utf8`/`fromUtf8` (no TextEncoder under QuickJS).
- Relocation kinds: call (auipc+jalr), hi20, lo12_i, lo12_s, pcrel (auipc+addi), abs32; `extern = 0xffffffff` marks
  the code's own addresses. Flag bit 0 RELOCATABLE = the assembler's `baseFree`.
- `test/image.test.ts`: round trip and damage (magic, version, CRC, an offset beyond the image, truncation); a
  property over the 150 rvc fuzz units; a program with a jump table (`%hi`/`%lo`), `lla`, `jalr`, a call and a tail
  call of a host function, loaded at its link base and 256 KiB higher, run with the ilp32f checks on.

### Why
- Relocations by symbol, not by fixed runtime address: the firmware binds names, so a rebuilt firmware with moved
  functions loads old images whose ABI hash matches (GBRV-006 §3.3).
- The fuzz property ties the loader to the encoder's (and so to GNU's) bytes: an image whose externals are bound at
  load time must equal what `as` + `ld` would have made with the addresses known.

### What worked
- `node --conditions=ctk-source --test test/image.test.ts`: 3 pass. All 150 fuzz units: the relocated code equals
  `assemble(..., { syms })` at 0x48000000 and at 0x48123400.
- `npm test` in `packages/rv32`: 21 tests, pass 21, fail 0.

### What didn't work
- No failures.

### What I learned
- An image of code with unresolved externals is always relocatable: the encoder never relaxes a call it cannot
  resolve, so every absolute or external reference stays a patchable auipc pair or word.

### What was tricky to build
- `lo12_s` patches the split S-type immediate (bits 31:25 and 11:7) and keeps rs1, rs2, funct3 and the opcode
  (mask 0x01fff07f).

### What warrants a second pair of eyes
- The format has no field for a minimum firmware version or for the code's required alignment beyond 4 bytes; the
  firmware loader (`rv32-p4` stream) should check what it needs (e.g. the executable PSRAM alias range of link_base).

### What should be done in the future
- The Wasm metadata (memory limits, data and element segments, globals, exports, imports) as a defined encoding of the
  `meta` blob, in `apps/wasm`.
- A C reader for the firmware; the layout above is the contract.

### Code review instructions
- `src/image.ts` `readImage` and `relocate`; `test/image.test.ts`.

### Technical details
- Header words at offsets 8..76: version, header size, abi_hash, flags, link_base, code_off, code_size, syms_off,
  nsyms, externs_off, nexterns, relocs_off, nrelocs, strings_off, strings_size, meta_off, meta_size, crc32.

## Step 6: The P4 cycle model as a timing layer over the emulator

I ported gb-riscv32's P4 cycle model (GBRV-003, `costmodel/`) into `src/cycles/`. Its caches, branch predictor and
memory system (`cache.js`, `bpred.js`, `memsys.js`) are copied line for line, with types added. The executor
(`rv32p4.js`) ran its own interpreter with the timing folded in. Its timing half became `CycleModel`, which steps the
`Machine` and charges each executed instruction from the step record (`lastPc`, `lastSize`, `lastWord`, `lastAddr`,
`counters.taken`). The charges follow the original's order exactly. The parameters (`params/p4-v1.json`, values only)
are a generated TS module.

Acceptance: a new ticket script runs every C fixture side by side in the original executor and in the port. On the
first run, every counter of five runs (9.55M instructions in total) was identical, floating-point cycle sums included.
The runs were int, float, double, a new `cache.c` written for the model's paths, and `cache.c` with a host function.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Optional milestone 6: if context allows, the P4 cycle model as a timing layer over the
emulator; acceptance is the original's cycle counts for the same instruction streams.
**Inferred user intent:** The RV32 backend's code can be costed on the host with the calibrated P4 model (rms error
2.0 % on 196 board kernels), without gb-riscv32 or the board.
**Commit (code):** see the commit after this entry — "CTK-007 rv32: the P4 cycle model as a timing layer (port of
gb-riscv32 costmodel, same counters)".

### What I did
- `src/cycles/cache.ts`, `bpred.ts`, `memsys.ts`: ported unchanged; types added; `_touch`/`_victim` became private
  `touch`/`pickVictim`.
- `src/cycles/p4-v1.ts`:
  - Generated by the new `scripts/01-p4-params-to-ts.mjs` from `params/p4-v1.json`.
  - Stripped as `costmodel/index.js loadParams` does.
  - It is a module, not JSON, so `src/` needs no file loading under QuickJS.
- `src/cycles/model.ts`:
  - `CycleModel(machine, params = P4_V1, { xipEnd, l2Size })` with `step`, `run`, `call` and `counters()` (the
    original's shape), plus `diffCounters`.
  - `stub(addr, hook, cost)` is a host function with a cycle cost, which returns like a RAS-predicted `ret`.
  - `EV`/`EVI` are the 30 event classes.
  - `timingOf(word)` is the original's `decode` reduced to what timing needs: kind, src1/src2/dst, md, store.
- `src/emu.ts`: a `cycleSource` hook, so reads of `cycle`/`mcycle` give the model's cycles (instret is unchanged).
- `test/c/cache.c` (new fixture; `tools/build-fixtures.ts` now takes program names, so the others were not rebuilt):
  - 48 noinline functions, 30 KB of code, more than the 16 KiB I-cache;
  - 384 KiB of `.bss`, more than the 256 KiB L2, with strided dirty stores and random reads;
  - a pointer chase, store-then-load of the same word, and mul/div chains;
  - recursion 15 deep, deeper than the 4-entry RAS;
  - a 16-case switch (a jump table), and data-dependent branches.
- `scripts/02-cycles-vs-costmodel.ts`:
  - Loads the original `rv32p4.js` via `createRequire` and checks that `P4_V1` deep-equals the stripped JSON.
  - Runs int, float, double, cache and cache+stub in both and requires the `counters()` JSON to be equal.
  - The original faults on ecall, so for this run only its `fault` is replaced by emit().
  - Writes the original's counters to `test/fixtures/cycles.json`.
- `test/cycles.test.ts`: the five runs against the fixture, plus a unit test: classes sum to cycles, snapshots
  subtract, the cycle CSR reads the model.

### Why
- The model is a layer, not a second interpreter. The Machine stays the one executor, and its semantics are tested
  against gcc and the host. The original duplicated the semantics, and its RV32F and RVC were copies of the book's.
- Taken or not comes from `counters.taken`, not from comparing the next pc with pc+len. A taken branch to pc+len is
  still taken in the original (BHT, BTB, lastTaken).

### What worked
- `node ttmp/.../scripts/02-cycles-vs-costmodel.ts --no-write`:
  ```
  int: same — 361534 instructions, 415651.022 cycles (CPI 1.150), 2937/54814 mispredicted, L1I 70 misses, L1D 72, L2 134, wb 0, 2524 values; original 288 ms, ours 230 ms
  float: same — 102041 instructions, 107673.059 cycles (CPI 1.055), 366/11393 mispredicted, L1I 12 misses, L1D 3, L2 14, wb 0, 11367 values; original 120 ms, ours 49 ms
  double: same — 8599611 instructions, 10029636.900 cycles (CPI 1.166), 37519/970353 mispredicted, L1I 155 misses, L1D 21, L2 165, wb 0, 944 values; original 5639 ms, ours 2152 ms
  cache: same — 244445 instructions, 2551468.698 cycles (CPI 10.438), 1351/29724 mispredicted, L1I 918 misses, L1D 15960, L2 14245, wb 12290, 8 values; original 189 ms, ours 98 ms
  cache+stub: same — 244105 instructions, 2549543.233 cycles (CPI 10.444), 1351/29724 mispredicted, L1I 900 misses, L1D 15960, L2 14236, wb 12290, 8 values; original 131 ms, ours 96 ms
  ```
- `cache.c` on the emulator gives the host's 8 values (checked in `cycles.test.ts`).
- `npm test`: 27 pass, 0 fail (the 21 of Step 5 + 6). The double run is about 2.9 s of it.
- Before building and running anything, I waited for a timing run in the wasm worktree to end:
  `node apps/wasm/bench/run.ts --no-build ...` and `bench-wazero` were live in `pgrep`.

### What didn't work
- Nothing failed. The first full comparison was already identical.

### What I learned
- The original's mcycle read returns the cycle count at the start of its `run` (`this.cycles` is written back only
  at the end). The port returns the current count. No fixture reads mcycle, so the counters are unaffected.
- Divergences from the original that cannot change the counters of a stream both can run:
  - The original executes A (amo, lr/sc); this emulator has no A.
  - The original faults on ecall/ebreak; here they retire as ALU instructions.
  - mcycle, as above.
- The P4 model on gcc -O2 code: CPI 1.06-1.17 with the working set in cache, and 10.4 on `cache.c`. There, PSRAM
  misses cost 154-164 cycles each.

### What was tricky to build
- Keeping the float sums bit-identical: every charge must be added to `t`/`cycles` in the original's order (fetch,
  second fetch for a straddling instruction, interlock, store-load, data access + write-backs, retire + penalty).
  The JSON comparison catches any reordering.
- Stubs: the original charges a stub without a fetch, adds `stub` cycles, then a RAS pop compared with ra. The port
  runs the hook through `Machine.step` and charges afterwards, comparing the RAS with the pc that `ret()` set.

### What warrants a second pair of eyes
- `CycleModel.step` dispatches on `m.hooks` before calling `m.step()`. A hook without a `stub()` cost is charged 0
  cycles + a RAS pop, as the original charges a stub that reports 0 cycles.

### What should be done in the future
- Per-PC/per-function profiles (`profile()`, `resetProfile()`, `stubBy` of the original) were not ported. The apps
  can add them on `step()` when they need them.
- `fit.js` (refitting costs from event counts) and `stubs.js` (ROM memcpy/memset cost tables) were not ported. The
  parameter module already carries `stubs` tables for whoever ports them.

### Code review instructions
- Start at `packages/rv32/src/cycles/model.ts` `step()` next to gb-riscv32 `costmodel/rv32p4.js` `run()`.
- Validate: `node ttmp/2026/12/05/CTK-007--*/scripts/02-cycles-vs-costmodel.ts --no-write` (needs the gb-riscv32
  checkout) and `cd packages/rv32 && npm test`.

### Technical details
- Original: gb-riscv32 costmodel at `8ca7dd0`, recorded in `test/fixtures/cycles.json`.
- `xipEnd` = link base + image bytes, so rodata/data reads take `d.xl2`/`d.xpsram` and `.bss` reads take
  `d.l2`/`d.psram`.

## Step 7: A publishable package layout, and the API gb-riscv32 can adopt

The coordinator relayed a decision by the user: gb-riscv32 will use `packages/rv32` once it is ready and published.
The package now has the same layout as `packages/toolkit`, so publishing needs no restructuring. It stays `private`;
publishing is not this stream's job. The README maps gb-riscv32's encoder API onto `assemble`.

Checking the README's example found a real bug. `CycleModel.call` set up the registers itself, so with the Machine's
ilp32f checks on, the final `ret` failed the return check (there was no initial frame). The fix moved the setup into a
new `Machine.enter`, which both calls use.

### Prompt Context
**User prompt (verbatim, relayed by the coordinator):** "yes, gb-riscv32 could use that package once it's ready and
published"
**Assistant interpretation:**
- Keep `"private": true`.
- Lay the package out like `packages/toolkit`:
  - the exports `ctk-source` → src, `types`/`default` → dist;
  - a `files` list;
  - a build to `dist/` with declarations;
  - tests on both the sources and `dist/`;
  - a README and a LICENSE.
- Keep an encoding and layout entry point that gb-riscv32's port can switch to without changing its output, and
  record where the API differs from gb-riscv32's.
- Do not touch gb-riscv32, which another agent is converting to TypeScript.

**Inferred user intent:** One RV32 machine layer shared by the Game Boy compiler and the Wasm backend, published once.
**Commit (code):** see the commit after this entry — "CTK-007 rv32: publishable layout (dist build, tests on dist,
README, LICENSE); Machine.enter for timed calls".

### What I did
- `package.json`:
  - the toolkit's shape: `main`/`types` → dist, exports `ctk-source`/`types`/`default`, and `files` (dist, src,
    README, LICENSE);
  - keywords, author, repository `directory: packages/rv32`, homepage, bugs, `publishConfig.access public`;
  - scripts `build`, `test:dist`, `prepack`;
  - still `"private": true`, version 0.1.0.
- `tsconfig.build.json` (as the toolkit's; `types: []`, so a node API in src/ also fails the build) and
  `tsconfig.dist.json` (test + tools against `dist/*.d.ts`). `LICENSE` is copied from `packages/toolkit` (MIT).
- `README.md`:
  - usage, a module table, the `Inst` record and what each part is checked against;
  - the gb-riscv32 mapping table, and limitations.
- `Machine.enter(entry, args, { fargs, sp })`: the setup half of `call` (registers, ra, pc, the checked frame).
  `call` and `CycleModel.call` both use it. `test/cycles.test.ts`'s unit test now runs with `checks: true`.
- Read only, to write the mapping: gb-riscv32 at `/home/manuel/code/wesen/go-go-golems/gb-riscv32` (`1e32fdf`),
  `compiler/rv32/encode.js` (`encode`, `encodeAll`, `HOST`); and the lab's `hir/p4/encode.js` (`encodeModule(s)`,
  `layoutSize`).

### Why
- The tests run twice (`npm test` on sources, `npm run test:dist` on the build) because a published package is the
  build, not the sources. The tests import the package by name, so the export condition picks which one they test.

### What worked
- `npm run test:dist`: build, type-check of test/ and tools/ against dist, then 27 pass, 0 fail.
- Resolution: without conditions the package resolves to `.../packages/rv32/dist/index.js`; with `--conditions=ctk-source`
  it resolves to `src/index.ts`.
- `npm pack --dry-run`: 77 files, 116.2 kB packed, 524.2 kB unpacked (before the README was added).
- `npm test`: 27 pass, 0 fail.
- The README example (copied to `test/zz-readme-example.mts` for one run, then deleted) gives
  `{ reason: 'return', steps: 33, a0: 55, ... }` and the timed `{ reason: 'return', a0: 55, cycles: 234.224…,
  instret: 33 }`, on the sources and on dist.

### What didn't work
- The first run of the README example, with `checks: true`:
  ```
  Rv32Fault [Error]: return address does not match the call at 0x4800000a
      at Machine.checkReturn (.../packages/rv32/dist/emu.js:189:19)
      at Machine.step (.../packages/rv32/dist/emu.js:427:30)
      at CycleModel.step (.../packages/rv32/dist/cycles/model.js:143:11)
  ```
  `CycleModel.call` did not push the Machine's checked frame. The cycle fixtures run with `checks: false`, so Step 6
  missed it. Fixed by `Machine.enter` (above).
- Running the example from the scratchpad directory printed only `Node.js v24.18.0`. That location has no
  node_modules from which `@go-go-golems/rv32` resolves, so I ran it from `packages/rv32/test/` instead.

### What I learned
- gb-riscv32's API differs from `assemble` in these places (the full table is in the README):
  - Input. gb-riscv32 takes machine functions of blocks:
    - `bcc {cc}` becomes `{ op: cc }`;
    - a block-final `j` to the next block is dropped by gb-riscv32's encoder, so the adapter must drop it;
    - `call {sym: {fn}}` goes through `HOST` names;
    - `la` (absolute `lui %hi` + `addi %lo`) becomes two lines with `reloc: 'hi' | 'lo'`;
    - `lahi`, and a load with `sym.table`, become `reloc`s;
    - tables `{ id }` become `{ name }`.
  - Output: `funcs` (Map) becomes `symbols` (functions and tables), and there are also `labels` and `unresolved`.
    There is no `slack`, and no table count.
  - Relocations: `{ kind: 'lo12', value }` becomes `{ kind: 'lo12_i' | 'lo12_s', sym: null, addend }`, plus `pcrel`.
  - Not checked: gb-riscv32's region-name and no-globals conventions.
  - The lab's `layoutSize` has no counterpart. The clean gb-riscv32 no longer exports it.

### What was tricky to build
- Nothing beyond the `enter` split.

### What warrants a second pair of eyes
- That a gb-riscv32 adapter really produces the same bytes. Both encoders match GNU `as` + `ld`, so for the same
  instruction stream they must agree, but no differential run of gb-riscv32's own inputs through both has been done.
  That belongs in gb-riscv32's port (its GBRV-006 `01-encode-vs-gas` regions are the natural corpus).

### What should be done in the future
- Before publishing:
  - version and changelog;
  - decide whether `tools/` (gas-check, build-fixtures) ships (it does not now);
  - a QuickJS run of the tests like `packages/toolkit`'s `scripts/quickjs-check.mjs`.
- If gb-riscv32 wants it: `slack` statistics and a `layoutSize(funcs, { rvc })` (ldLayout without call relaxation).

### Code review instructions
- `packages/rv32/package.json`, `tsconfig.build.json`, `tsconfig.dist.json` next to `packages/toolkit`'s.
- `packages/rv32/README.md` "For gb-riscv32".
- `src/emu.ts` `enter`/`call`, and `src/cycles/model.ts` `call`.
- Validate: `cd packages/rv32 && npm test && npm run test:dist`.

### Technical details
- N/A

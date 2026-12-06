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
LastUpdated: 2026-12-05T21:27:46.402127719-05:00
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

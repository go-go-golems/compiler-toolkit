# @go-go-golems/rv32

RV32IMFC for the ESP32-P4, in TypeScript with no runtime dependencies. The package contains:

- ISA tables;
- an encoder whose compressed-instruction choice and relaxation give the same bytes as GNU `as` + `ld`;
- a decoder and disassembler;
- an emulator with exact binary32 arithmetic;
- relocatable code images;
- the P4 cycle model calibrated on the board.

It is the machine layer of the toolkit's RV32 backend (`apps/wasm`, CTK-007). It is also meant for
[gb-riscv32](https://github.com/go-go-golems/gb-riscv32), whose `compiler/rv32/{isa,rvc,encode}.js` it ports and
extends.

The package is `private` for now; it will be published to npm once it is ready. `src/` is plain ES2022 with erasable
type annotations and no host APIs, so it can also run under QuickJS (on the P4 itself).

## Using it

```ts
import { assemble, disasm, Machine, X, imageOf, loadImage, abiHash, CycleModel } from '@go-go-golems/rv32';

// functions of `as` lines -> machine code linked at a base address
const a = assemble([
  { name: 'sum', code: [
    { op: 'li', rd: X.a1, imm: 0 },
    { label: 'loop' },
    { op: 'add', rd: X.a1, rs1: X.a1, rs2: X.a0 },
    { op: 'addi', rd: X.a0, rs1: X.a0, imm: -1 },
    { op: 'bnez', rs1: X.a0, target: 'loop' },
    { op: 'mv', rd: X.a0, rs1: X.a1 },
    { op: 'ret' },
  ] },
], { base: 0x48000000 });            // options: syms (external addresses), rvc = true, maxAlign = 4
console.log(disasm(a.bytes, a.base).join('\n')); // objdump -M no-aliases text

// run it
const m = new Machine({ checks: true }); // checks: ilp32f calling convention at every call and return
m.map('code', a.base, a.bytes, 'rx');
m.map('stack', 0x4ff00000, 0x10000, 'rw');
m.call(a.symbols.get('sum')!, [10], { sp: 0x4ff10000 }); // -> { reason: 'return', a0: 55, ... }

// time it on the P4 model (a layer over the same Machine)
const cm = new CycleModel(m);
cm.call(a.symbols.get('sum')!, [10], { sp: 0x4ff10000 }); // -> { cycles, instret, ... }; cm.counters() per class
```

### Modules

| Module | What |
| --- | --- |
| `isa.ts` | Registers (`X`, `F`, ABI names), `Inst` records, the format and opcode tables (`OPS`, `PSEUDO`, `BRANCHES`), rounding modes, CSRs, `encode32`. |
| `rvc.ts` | The encoding gas picks for one line (`form`), compressed where gas's opcode table allows; `expand` turns pseudo instructions into base instructions. |
| `asm.ts` | `assemble(funcs, { base, syms, rvc, maxAlign })`, the assembler and linker. It replays gas's per-section branch relaxation and ld's call relaxation and alignment-nop deletion. It returns the bytes, `symbols`, `labels` (`fn:label`), `relocs` by symbol, `unresolved` externals, statistics and `baseFree`. |
| `print.ts` | `printAs` (the GNU `as` source of the same functions) and `linkerScript`, which is how the encoder is checked against binutils. |
| `decode.ts` | `decode32`, `decodeC`/`expandC` (RVC to 32-bit), `decodeAt`, `format`, `disasm`. |
| `emu.ts` | `Machine`: RV32IMFC + Zicsr. It has memory regions with permissions (`map`, `unmap`, `resize`), hooks at addresses and on ecall/ebreak/CSRs, `call`/`run`/`step`, counters, and a per-step record for timing layers. The ilp32f checks (`checks: true`) can exempt pinned registers (`pinned: [25, 26, 27]` for s9-s11), and `depth`/`unwind(depth)` forget the calls a trap leaves open (a longjmp). |
| `f32.ts` | Exact binary32 (every rounding mode, `fflags`), exported as `f32`. |
| `image.ts` | Code images: `writeImage`, `imageOf(assembled, { abiHash, meta })`, `readImage`, `relocate`, `loadImage(machine, bytes, …)`. An image is an 80-byte header (magic `RV32IMG1`, version, ABI hash, CRC32), code for a link base, symbols, externs, relocations by symbol, strings and an opaque metadata blob. |
| `cycles/` | `CycleModel(machine, params = P4_V1)`: the gb-riscv32 GBRV-003 P4 cycle model, with L1I/L1D/L2 caches, BHT/BTB/RAS, operand interlocks and PSRAM/SRAM paths. It counts events and cycles in 30 classes; the parameters were fitted over 196 board kernels. |

### Instruction records

An `Inst` is one line of `as` source: `{ op, rd?, rs1?, rs2?, rs3?, imm?, rm?, csr?, target?, sym?, reloc? }`.

- `op` is a base instruction (`addi`, `fmadd.s`, `csrrw`, …) or a pseudo (`li`, `mv`, `j`, `bnez`, `call`, `tail`,
  `ret`, `lla`, …).
- Single-source pseudos take their source in `rs1`.
- `target` names a label of the same function.
- `sym` names a function, a jump table or an external. With `reloc: 'hi' | 'lo'` it is `%hi(sym)` / `%lo(sym)`.
- A label is `{ label: 'name' }`.
- A function's jump tables are `tables: [{ name, labels }]`. They are placed after all code, aligned to 4.

## How it is checked

| Part | Check | Result |
| --- | --- | --- |
| Encoder | 256 generated units: sweeps of every op and operand class, branch reach, 72 call-relaxation layouts, 180 random functions, with and without RVC. Each is assembled and linked by ESP-IDF 5.4.2's binutils 2.43.1 (`npm run gas-check`) and compared byte for byte. The GNU sizes and CRCs are in `test/fixtures/gas-corpus.json`, so `npm test` needs no toolchain. | 705,948 instructions, 0 bytes differ |
| Disassembler | Compared with `objdump -M no-aliases` on the same corpus. | 706,324 lines, 0 differ |
| Emulator | C programs compiled with `riscv32-esp-elf-gcc -O2 -march=rv32imafc_zicsr_zifencei -mabi=ilp32f`, libgcc linked; ilp32f checks on. | Every emitted value equals the host build of the same C |
| libgcc double routines | Checked bit for bit against JS doubles, NaN behaviour recorded (`test/softfloat.test.ts`). | Equal |
| Cycle model | Same counters as the original executor (gb-riscv32 `costmodel/rv32p4.js`) on every C fixture, cycles included (`test/fixtures/cycles.json`). | Equal |

```sh
npm test              # type-check (sources, and src/ with no host types) + tests on the sources
npm run test:dist     # build dist/ and run the same tests against it
npm run gas-check     # re-check the encoder and disassembler against binutils (needs the ESP-IDF toolchain)
npm run fixtures      # rebuild the C fixtures (needs the toolchain and a host cc)
```

## For gb-riscv32

`assemble` is the same three-stage layout as gb-riscv32's `compiler/rv32/encode.js` (`encode`/`encodeAll`), with the
same options (`base`, `syms`, `rvc`, `maxAlign`) and the same bytes for the same instruction stream. Both match GNU
`as` + `ld`. What an adapter from gb-riscv32's machine functions has to map:

| gb-riscv32 (`encode(tm, fns, opts)`) | `assemble(funcs, opts)` |
| --- | --- |
| A machine function's blocks | One `Func`: a `{ label }` line before each block's instructions. |
| `j` at the end of a block whose target is the next block (dropped by the encoder) | The adapter drops it. `assemble` encodes every line it is given. |
| `bcc { cc, rs1, rs2, target }` | `{ op: cc, rs1, rs2, target }` |
| `call { sym: { fn } }`, a host function through `HOST` (`rd_slow` → `gb_read_slow`) | `{ op: 'call', sym: 'gb_read_slow' }`. The address comes from `syms`, or it is left as a relocation. |
| `la { sym }`: `lui %hi` + `addi %lo`, absolute | Two lines: `{ op: 'lui', rd, sym, reloc: 'hi' }` and `{ op: 'addi', rd, rs1: rd, sym, reloc: 'lo' }`. (`lla` is the pc-relative form.) |
| `lahi`, and a load with `sym: { table }` | `{ op: 'lui', …, reloc: 'hi' }` and `{ op: 'lw', …, sym, reloc: 'lo', imm }`. |
| Jump tables `{ id, labels }` | `tables: [{ name, labels }]`. Names share the symbol namespace with functions. |
| Result `funcs: Map(name → address)`, `tables` (a count) | `symbols: Map` (functions and tables), plus `labels`. |
| `relocs: { at, kind: 'call' \| 'hi20' \| 'lo12' \| 'abs32', sym?, value? }` (`value` relative to base) | `relocs: { at, kind: 'call' \| 'hi20' \| 'lo12_i' \| 'lo12_s' \| 'pcrel' \| 'abs32', sym: name \| null, addend }`. `sym: null` is the code itself, and `addend` is relative to base. |
| `slack: { ret, br, call }` | Not computed. |
| Checks of gb-riscv32's conventions (region function names, no globals) | Not checked: `assemble` takes any functions. |

## Limitations

- No `.balign` inside a function, and no global pointer. Addresses within 256 KiB of 0 or of 4 GiB are refused (ld
  would relax there differently).
- No A extension, Zba/Zbb or the P4's custom extensions (PIE) in the encoder or the emulator.
- Binary32 arithmetic goes through BigInt, which is exact but slow.
- The cycle model's per-PC profile, cost refitting and ROM-routine cost tables of the original are not ported.

## License

MIT

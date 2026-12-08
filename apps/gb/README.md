# apps/gb: gb-riscv32

Game Boy games compiled to RV32 machine code on the host and run on the ESP32-P4 of a
[PicoCalc](https://www.clockworkpi.com/picocalc) handheld. The board runs an emulator (CPU interpreter, PPU, sound,
battery saves on the SD card); when the SD card holds a **code image** for the game, the emulator runs the game's hot
code as native RV32 instead of interpreting it, and interprets the rest.

```
 ROM ──► training runs (host emulator) ──► profiles ──► discovery, regions ──► compiler ──► code image (.gbimg)
                                                                                               │  SD card
 PicoCalc firmware: interpreter + dispatcher ◄── image engine: check, relocate, code cache ◄────┘
```

- **Compiler** (`compiler/`, TypeScript that node ≥ 22.18 runs as it is; `npm run typecheck` checks it): finds the
  game's code from where training runs went, groups blocks into regions, and compiles each region through an SSA IR
  with an O2 pass pipeline, instruction selection, linear-scan register allocation and a byte-exact RV32 encoder (with
  compressed instructions). It is built on
  [`@go-go-golems/compiler-toolkit`](https://github.com/go-go-golems/compiler-toolkit).
- **Runtime** (`runtime/`, C): the emulator core shared by the host and the board, and the image loader's portable
  half.
- **Firmware** (`firmware/`, ESP-IDF 5.4.2): LCD, keyboard, sound, SD card, the serial console, the image engine.
- **Host emulator** (`host/`): training runs, reference hash lists, the CPU test.

Compiling happens on the host only; the P4 loads the result. ROMs are not part of this repository and nothing
derived from their bytes is committed.

## Status

| | |
|---|---|
| Compiler | byte-identical to the lab's on all 1,728 regions of three games (`npm run golden`) |
| Code images | the C loader, placing each image at three addresses, reproduces every region of the three games (`npm run image-check`) |
| CPU | 1,462,272 single-instruction vectors against the SM83 specification, 0 mismatches (`make cpu-test`) |
| On the board | each game's image loads, and compiled code gives the host interpreter's frame hashes, cycle counts and sound hashes on all three games; damaged images, other games' images and images for another runtime are refused |

## Performance

On the PicoCalc's ESP32-P4 (360 MHz), 3,000 unpaced frames of scripted play, sound on, microseconds per frame (a Game
Boy frame lasts 16,742 µs):

| | SML | Metroid II | SML2 |
|---|---:|---:|---:|
| compiled, PIE renderer | 540.1 | 670.9 | 630.7 |
| interpreted, PIE renderer | 990.1 | 1,302.5 | 1,446.8 |
| compiled, no drawing | 198.3 | 236.5 | 280.3 |
| interpreted, no drawing | 646.5 | 869.2 | 1,098.8 |

95-98% of the cycles run in compiled code. In paced play with sound, SML2 uses about 5.5% of each frame. Loading an
image takes 1.5 s (SML) to 3.3 s (SML2).

For comparison, the lab linked its compiled code into the firmware. Its Stage 1 code took 195.2 µs for SML
without drawing; here SML takes 197.5 µs with sound off, and the sound unit, which the lab did not have yet, costs
1.6-2.5 µs. The lab's Stage 2 code chains regions directly, which this compiler does not do. It was 10-14% faster
than this code without drawing, and 2-4% faster with drawing and sound.

This app was the repository go-go-golems/gb-riscv32 until CTK-022 moved it here with its history (`git log -- apps/gb`);
its tickets GBRV-012 and GBRV-013 (the port to TypeScript) are in `ttmp/2026/12/05/`. The development history (four
compiler generations, six engines, the measurements) is in the lab,
[wesen/2026-12-04--gb-riscv32](https://github.com/wesen/2026-12-04--gb-riscv32); `docs/provenance.md` maps each part
to the lab ticket that made it.

## Requirements

- node ≥ 22.18 (it runs the TypeScript sources directly) and npm (`npm ci` at the repository's root: this is the
  workspace `apps/gb` of the compiler-toolkit monorepo, on the toolkit's sources in `packages/toolkit`); a C compiler and
  make (host emulator, tests)
- for the firmware: [ESP-IDF v5.4.2](https://docs.espressif.com/projects/esp-idf/en/v5.4.2/esp32p4/) and a PicoCalc
  with the ESP32-P4 core
- your own ROM files, named as in `games.json`, in a directory outside the repository: the first of `$GB_ROMS`,
  `$CTK_THIRD_PARTY/gb-roms` and `_third_party/gb-roms` beside the checkout (`tools/roms.ts`;
  `node --conditions=ctk-source tools/roms.ts dir` says which). Without them the checks on the games skip, saying why.

## From a ROM to the board

```sh
npm ci                             # at the repository's root; the rest in apps/gb
make host                          # build/host/gbrv-host and gbrv-host-profile
tools/train.sh sml                 # six seeded training runs: build/games/sml/prof/*.txt
npm run gbrv -- image sml         # compile every region: build/games/sml/sml.gbimg
npm run gbrv -- inspect build/games/sml/sml.gbimg

tools/fw-build.sh                  # the firmware with the ROMs of games.json embedded: build/fw/gbrv-p4.bin
tools/gbrv.py flash                # writes only the app partition
tools/gbrv.py put build/games/sml/sml.gbimg 2c27ec70/images/sml.gbimg   # over USB to /sd/gbrv/<rom crc32>/images/
```

Or write the image to a mounted card: `npm run gbrv -- image sml --sd /media/$USER/CARD`. On the board, loading
a game loads its image; the console (`tools/gbrv.py cmd LINE`) has `images`, `image`, `image use NAME|none` and
`mode compiled|interp`. `tools/gbrv.py compare sml 3000 compiled` runs the same scripted input on the board and on
the host's interpreter and compares every frame hash.

Games are listed in `games.json` (key, title, ROM file name, start keys for training); adding one is adding an entry.

## Tests

| command | needs | checks |
|---|---|---|
| `npm run check` | node | the type check (`tsc`, against the toolkit's sources) |
| `npm test` | node, cc | the type check, then the compiler on a synthetic program (its blocks found, compiled and encoded), MBC1 ROM0 remapping, liveness, the checked inputs, the image writer and loader (every relocation kind, refusals); with the toolkit's checks off and on |
| `make cpu-test` | node, cc | the interpreter against the SM83 specification |
| `make pie-test` | cc | the P4's PIE renderer, its SIMD operations emulated, against the reference renderer on random spans |
| `npm run golden` | ROMs | every region of every game against `tests/golden/` (size and CRC, with and without RVC): a diagnostic of which regions' code changed, not a gate |
| `npm run image-check` | ROMs | each game's image, placed by the C loader at three bases, equals direct encoding |
| `node --conditions=ctk-source tools/gb-layout.ts` | ESP-IDF toolchain | `compiler/gb-layout-rv32.json` is the firmware's `gb_t` layout |

The checks needing ROMs train the games first when they have no profiles (`tools/train.sh`, about 15 s for all three).
The repository's gate (`npm run gate`, `.gate.d/40-suites-gb.ts`) runs `npm run check`, `npm test`, `make cpu-test`,
`make pie-test` and, where the ROMs are (uu), `npm run image-check`.

## Documentation

- `docs/architecture.md`: the parts and how they fit together
- `docs/image-format.md`: code images (the normative description is `runtime/gb_image.h`)
- `docs/provenance.md`: where each part comes from
- `AGENTS.md`: rules for working on this app (ROMs, the shared board), beside the repository's `AGENTS.md`

## Licence

MIT (`LICENSE`). Parts of `compiler/` and `runtime/` come from the book workspace "One Machine, Many Targets"
under the ISC licence; see `NOTICE`.

# gb-riscv32

Game Boy games compiled to RV32 machine code on the host and run on the ESP32-P4 of a
[PicoCalc](https://www.clockworkpi.com/picocalc) handheld. The board runs an emulator (CPU interpreter, PPU, sound,
battery saves on the SD card); when the SD card holds a **code image** for the game, the emulator runs the game's hot
code as native RV32 instead of interpreting it, and interprets the rest.

```
 ROM ──► training runs (host emulator) ──► profiles ──► discovery, regions ──► compiler ──► code image (.gbimg)
                                                                                               │  SD card
 PicoCalc firmware: interpreter + dispatcher ◄── image engine: check, relocate, code cache ◄────┘
```

- **Compiler** (`compiler/`, JavaScript, node ≥ 22): finds the game's code from where training runs went, groups
  blocks into regions, and compiles each region through an SSA IR with an O2 pass pipeline, instruction selection,
  linear-scan register allocation and a byte-exact RV32 encoder (with compressed instructions). It is built on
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
| Firmware | builds; **not yet run on the board** with images |

The development history (four compiler generations, six engines, the measurements) is in the lab,
[wesen/2026-12-04--gb-riscv32](https://github.com/wesen/2026-12-04--gb-riscv32); `docs/provenance.md` maps each part
to the lab ticket that made it.

## Requirements

- node ≥ 22 and npm; a C compiler and make (host emulator, tests)
- for the firmware: [ESP-IDF v5.4.2](https://docs.espressif.com/projects/esp-idf/en/v5.4.2/esp32p4/) and a PicoCalc
  with the ESP32-P4 core
- your own ROM files in `roms/` (a directory or a link), named as in `games.json`

## From a ROM to the board

```sh
npm ci
make host                          # build/host/gbrv-host and gbrv-host-profile
tools/train.sh sml                 # six seeded training runs: build/games/sml/prof/*.txt
node tools/gbrv.mjs image sml      # compile every region: build/games/sml/sml.gbimg
node tools/gbrv.mjs inspect build/games/sml/sml.gbimg

tools/fw-build.sh                  # the firmware with the ROMs of games.json embedded: build/fw/gbrv-p4.bin
tools/gbrv.py flash                # writes only the app partition
tools/gbrv.py put build/games/sml/sml.gbimg 2c27ec70/images/sml.gbimg   # over USB to /sd/gbrv/<rom crc32>/images/
```

Or write the image to a mounted card: `node tools/gbrv.mjs image sml --sd /media/$USER/CARD`. On the board, loading
a game loads its image; the console (`tools/gbrv.py cmd LINE`) has `images`, `image`, `image use NAME|none` and
`mode compiled|interp`. `tools/gbrv.py compare sml 3000 compiled` runs the same scripted input on the board and on
the host's interpreter and compares every frame hash.

Games are listed in `games.json` (key, title, ROM file name, start keys for training); adding one is adding an entry.

## Tests

| command | needs | checks |
|---|---|---|
| `npm test` | node, cc | the compiler on a synthetic program (pinned machine code), liveness, the image writer and loader (every relocation kind, refusals) |
| `make cpu-test` | node, cc | the interpreter against the SM83 specification |
| `make pie-test` | cc | the P4's PIE renderer, its SIMD operations emulated, against the reference renderer on random spans |
| `npm run golden` | ROMs, profiles | every region of every game against `tests/golden/` (size and CRC, with and without RVC) |
| `npm run image-check` | ROMs, profiles | each game's image, placed by the C loader at three bases, equals direct encoding |
| `node tools/gb-layout.mjs` | ESP-IDF toolchain | `compiler/gb-layout-rv32.json` is the firmware's `gb_t` layout |

## Documentation

- `docs/architecture.md`: the parts and how they fit together
- `docs/image-format.md`: code images (the normative description is `runtime/gb_image.h`)
- `docs/provenance.md`: where each part comes from
- `AGENTS.md`: rules for working in this repository (diaries, ROMs, exactness, the shared board)

## Licence

MIT (`LICENSE`). Parts of `compiler/` and `runtime/` come from the book workspace "One Machine, Many Targets"
under the ISC licence; see `NOTICE`.

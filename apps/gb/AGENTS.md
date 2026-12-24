# AGENTS.md — apps/gb (gb-riscv32)

Game Boy (SM83) games compiled to RV32 machine code on the host and run on an ESP32-P4 (a PicoCalc handheld) from
code images on its SD card, with an interpreter for everything else. Start with `README.md` and `docs/`. This app
follows the repository's `AGENTS.md` (the diary in docmgr tickets under the root `ttmp/`, gates, refactors); what is
particular to it is below. Its own history up to the move is ticket GBRV-012 (`ttmp/2026/12/05/GBRV-012--*`); the
move is CTK-022.

The lab, `wesen/2026-12-04--gb-riscv32`, is where every part was developed and measured. It is read-only reference:
its tickets explain why things are as they are (`docs/provenance.md` maps each part to them), and checks may run its
code, read-only, through `GBRV_LAB=<path to a lab checkout>`.

## Rules of this app

- **ROMs never enter git.** `*.gb`, `*.gbc`, `*.sav` and `roms` are ignored (the root `.gitignore`). The ROMs live
  outside the repository (`tools/roms.ts`: `$GB_ROMS`, `$CTK_THIRD_PARTY/gb-roms`, `_third_party/gb-roms` beside the
  checkout); a check that needs them skips without them, saying why. Nothing derived from a ROM's bytes is committed
  either: profiles, records and code images live under `build/`. The golden tables in `tests/golden/` hold only CRCs,
  sizes and counts. Do not paste ROM bytes, disassembly of commercial code or game graphics into docs or commits.
- ROM files and downloaded archives are untrusted input: parse them, never run tools from inside their directories.
- **Behaviour is gated, not machine code** (the repository's "Gates"). A change to `compiler/` or the toolkit may change
  any region's code; it must keep `npm test`, `make cpu-test`, `make pie-test`, `npm run image-check` and, for a change
  to generated code, `tools/gbrv.py compare GAME FRAMES compiled` on the board (frame hashes and cycle counts against
  the host's interpreter). `npm run golden` (every region against the lab's tables) says which regions changed: a
  diagnostic, never a requirement. These are what the result must pass, not what to run after each edit: the root's
  "Tests while you work" holds here too.
- Code in `compiler/` that came from "One Machine, Many Targets" keeps its notice (`NOTICE`).

## Hardware and toolchain

- Board: PicoCalc with an ESP32-P4 (Waveshare ESP32-P4-WIFI6 core, chip revision v1.3, 32 MB flash, 32 MB PSRAM),
  console on UART0 through a CH343 bridge: `/dev/serial/by-id/usb-1a86_USB_Single_Serial_5B61091051-if00`
  (usually `/dev/ttyACM0`; it re-enumerates after a power cycle, so use the by-id path). `/dev/ttyUSB0` (CH340) is a
  different, unrelated adapter.
- ESP-IDF v5.4.2: `source ~/esp/esp-idf-5.4.2/export.sh`. Compiler `riscv32-esp-elf-gcc` 14.2.
- Keep the partition table identical (`nvs`, `phy_init`, `factory` 8 MB, `agentstore`, `files` FAT) so the user's
  `/files` data survives; flash only the app when possible (`idf.py app-flash`). Never pass `--force` to override a
  chip-revision mismatch.
- Only one process may open the serial port at a time. Close monitors before flashing.

## Sharing the board

There is one PicoCalc, shared with the lab, `apps/wasm/p4`, Doom's P4 builds and every worktree. Before any use of the
serial port or flashing, take the lease: `tools/board-lock.sh acquire <your-role>` (the same lease as the lab's,
`~/.cache/gbrv-board.lock`); when the session is over (at most about 30 minutes), `tools/board-lock.sh release
<your-role>`. Flash your own firmware at the start of each session; never assume the board still runs what you left on
it. Do not hold the lease during host-only work. If the keyboard wedges (I2C NACKs), the PicoCalc needs a power cycle
by the user: release the lease and report it.

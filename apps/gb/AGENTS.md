# AGENTS.md — gb-riscv32

Game Boy (SM83) games compiled to RV32 machine code on the host and run on an ESP32-P4 (a PicoCalc handheld) from
code images on its SD card, with an interpreter for everything else. Start with `README.md` and `docs/`; the work in
progress is in docmgr tickets under `ttmp/` (`docmgr ticket list`).

This repository is the clean version of the lab, `wesen/2026-12-04--gb-riscv32`, where every part was developed and
measured. The lab is read-only reference: its tickets explain why things are as they are (`docs/provenance.md` maps
each part to them), and checks may run its code, read-only, through `GBRV_LAB=<path to a lab checkout>`.

## The diary is mandatory

Every agent that works in this repository keeps a diary while it works — the main agent and every subagent.
No exceptions: a change without a diary entry is not finished.

- Each ticket has its diary in `ttmp/<date>/<TICKET>--*/log/`. The main agent writes `01-diary.md`; each subagent
  creates its own file (`docmgr doc add --ticket <TICKET> --doc-type log --title "Diary: <role>"`) and never writes
  into another agent's diary.
- Write entries as you go, not at the end. Record failures promptly with the exact command and the exact relevant
  error text. Never invent output.
- Quote the user's request verbatim the first time it appears; later steps link to that step.
- Keep historical entries intact; correct them only with an attributed note.
- Use the step format: `## Step N: title`, one or two paragraphs, then `### Prompt Context`, `### What I did`,
  `### Why`, `### What worked`, `### What didn't work`, `### What I learned`, `### What was tricky to build`,
  `### What warrants a second pair of eyes`, `### What should be done in the future`, `### Code review instructions`,
  `### Technical details` ("N/A" where a section does not apply). A routine checkpoint may use the short form:
  `### Evidence and commits`, `### Noteworthy decisions or failures`, `### Remaining requirements and next action`.

## Repository rules

- **ROMs never enter git.** `*.gb`, `*.gbc`, `*.sav` and `roms` are ignored; `roms` is a local directory or link.
  Nothing derived from a ROM's bytes is committed either: profiles, records and code images live under `build/`.
  The golden tables in `tests/golden/` hold only CRCs, sizes and counts. Do not paste ROM bytes, disassembly of
  commercial code or game graphics into docs or commits.
- ROM files and downloaded archives are untrusted input: parse them, never run tools from inside their directories.
- **The compiler's output is exact.** A change to `compiler/` that changes any region's machine code is a deliberate
  change: it updates `tests/golden/` in the same commit and says why. `npm run golden` checks every region.
- Code in `compiler/` that came from "One Machine, Many Targets" keeps its notice (`NOTICE`).
- Commit at coherent, validated boundaries with a message that says what and why. Do not commit build outputs.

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

There is one PicoCalc, shared with the lab and every worktree. Before any use of the serial port or flashing, take
the lease: `tools/board-lock.sh acquire <your-role>`; when the session is over (at most about 30 minutes),
`tools/board-lock.sh release <your-role>`. Flash your own firmware at the start of each session; never assume the
board still runs what you left on it. Do not hold the lease during host-only work. If the keyboard wedges (I2C
NACKs), the PicoCalc needs a power cycle by the user: release the lease and report it.

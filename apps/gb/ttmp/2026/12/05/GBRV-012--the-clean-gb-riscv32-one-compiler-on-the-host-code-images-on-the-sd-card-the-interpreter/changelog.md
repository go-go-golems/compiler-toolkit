# Changelog

## 2026-12-05

- Initial workspace created
- Phases 1-3 (4d64efd, 4a646c4): skeleton and plan; golden tables from the lab; runtime, host emulator and CPU test
  equal to the lab's (profiles and 8,000-frame hash lists identical).
- Phase 4: the compiler as ES modules on `@go-go-golems/compiler-toolkit` 0.1.0; book code owned; irwb replaced by
  the toolkit's dataflow, loops and dominators; `npm run golden`: all 1,728 regions equal to the lab's, norvc and rvc.
- Phase 5: code images: format (`runtime/gb_image.h`), writer (`compiler/image.js`, `gbrv image`), the C loader
  (`runtime/gb_image.c`); placed by the loader at three bases, all regions of the three games equal direct encoding.
- Phase 6: the firmware without the lab's engines and QuickJS, with the image engine (`images`, `image use`); builds
  without warnings, partition table identical to the lab's; not yet on the board.
- Phase 7: README and docs (architecture, image format, provenance); CI without ROMs (host tests, CPU test, firmware
  build).
- Clean-up: the lab's experiment hooks and modes removed from runtime, host and firmware (host hash lists identical);
  `make pie-test`; NOTICE names the book's runtime files.
- Compiler clean-up: region chaining and the lab's module builders removed, comments name this repository's files;
  golden unchanged.
- Published: github.com/go-go-golems/gb-riscv32 (public); CI green on the first run; actions moved to v7.
- Phase 8 on the board: images load (1.5-3.3 s); frame hashes, cycles and sound hashes equal the host's for all three
  games, compiled and interpreted; damaged, other-ROM and other-runtime images refused with their reasons; timing in
  the README (compiled SML 540 µs a frame with PIE and sound, 10-14% behind the lab's Stage 2 code without drawing).

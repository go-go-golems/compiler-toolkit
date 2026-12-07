# Tasks

Phases of design-doc/01 §6.

- [x] 1. Skeleton: repository, AGENTS.md, LICENSE, NOTICE, ticket, diary, plan
- [x] 2. Golden tables from the lab (`tools/golden-from-lab.mjs`, `tests/golden/`)
- [x] 3. Runtime and host emulator: C sources, build, `cpu-test`; hash lists and profiles equal to the lab's
- [x] 4. Compiler: ES modules on `@go-go-golems/compiler-toolkit`; book pieces owned; irwb replaced; golden check on
      all 1,728 regions, norvc and rvc
- [x] 5. Image: writer, relocations, the loader's portable half in C, host loader check, `gbrv image`
- [x] 6. Firmware: without the dropped engines and QuickJS; the image engine; `images`, `image use`; builds
- [x] 7. Docs and CI; clean-up; publish `go-go-golems/gb-riscv32`
  - [x] README, docs/architecture.md, image-format.md, provenance.md
  - [x] CI without ROMs: generated interpreter, npm test, cpu-test, firmware build (layout asserts)
  - [x] comments that still name lab paths (Steps 8, 9)
  - [x] dead code from the lab's experiments: `G.slice`, `on_block`, host lockstep/misses/block-stats/trace, APU
        `NONE`, firmware `sound synth|none|path`, PIE bench (self-test kept: `make pie-test`); the book's files kept
        whole (Step 8)
  - [x] dead code in compiler/: chaining, the book-module builders, codeSize, constSnippet (Step 9)
  - [x] publish: public at github.com/go-go-golems/gb-riscv32 (Step 10)
- [x] 8. Board: hash lists per game, refusal tests, timing against the lab (Step 11)
  - [x] flash, upload the three images, default pick, `images`, `image use NAME|none`
  - [x] frame hashes and cycles against the host, compiled and interpreted: 0 differ, three games
  - [x] sound hashes against the host: 0 differ, three games
  - [x] refusals: damaged (CRC), another runtime (ABI), another ROM
  - [x] timing against the lab; README Performance section
- [ ] Lab: tag `lab-final` (ask before pushing to the lab's repo)
- [ ] Later: Stage 2 (region chaining) in images, 10-14% CPU-only (GBRV-006 design §3.2)

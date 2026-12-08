---
Title: 'Plan: zstd, xz and chibicc on ctk-c'
Ticket: CTK-023
Status: active
Topics:
    - c-compiler
    - realworld
    - wasm
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Rungs 10 (zstd 1.6.0, xz 5.8.4 liblzma) and 7 (chibicc 90d1f7f) of CTK-011's ladder: pinned versions, oracles, the port layer, and what ctk-c and wasi-libc may lack."
LastUpdated: 2026-12-07T09:43:45.34527079-05:00
WhatFor: "The plan for CTK-023, for the agent doing it and for review."
WhenToUse: "Before working on these rungs, or when one fails in a way the plan did not foresee."
---

# Plan: zstd, xz and chibicc on ctk-c

## Executive summary

CTK-011's ladder takes ctk-c (apps/c) through real C projects, each with an oracle that does not trust the project.
Rungs 1-6, 8 and 12 are in `apps/c/realworld/` (CoreMark, Embench, cJSON, zlib, SQLite, Lua, QuickJS, Doom). CTK-023
adds rung 10, two more data libraries (zstd and xz's liblzma), and rung 7, a compiler as input (chibicc). Each is a
`manifest.json` beside the others, built by ctk-c against wasi-libc and run on the native engine (our x86-64 backend),
judged against its own checks and against the reference build, timed through `tools/bench` on uu, and gated in
`tools/gate/suites.ts` (`realworld/<project>/native`).

The request (2026-12-07), after "Coverage: three medium ladder rungs (MicroPython, zstd and xz, chibicc)" was
proposed: "start the ladder too". MicroPython is CTK-024's, in parallel.

## Versions (pinned with sha256 in each manifest)

| project | version | archive | sha256 | why this one |
|---|---|---|---|---|
| zstd | 1.6.0 (2026-11-23) | `github.com/facebook/zstd/releases/download/v1.6.0/zstd-1.6.0.tar.gz` | `2ba599ae…f5e9b8` (equals the release's `.sha256` asset) | the latest release |
| xz | 5.8.4 (2026-09-09) | `github.com/tukaani-project/xz/releases/download/v5.8.4/xz-5.8.4.tar.gz` | `0014c788…591d9` (GPG signature by Lasse Collin's key `3690C240…69184620` verified) | 5.8.5 is four days old: the same seven-day release age the user's npm configuration asks of packages (xz's history makes a fresh release the wrong one to take first) |
| chibicc | commit `90d1f7f` (2020-12-07, the last on `main`) | `github.com/rui314/chibicc/archive/90d1f7f….tar.gz` | `cadb44e8…ef791e0` | chibicc has no releases |

## Oracles

### zstd (rung 10)

- **Round trips over a fixed corpus** (our `roundtrip.c`, as zlib's): files of the source tree and generated data,
  compressed at levels -5…19, with each strategy, with and without checksums and dictionaries, through the one-shot,
  the streaming and the dictionary APIs, decompressed and compared. A digest over every compressed byte (a CRC-32 of
  our own, so that the check does not rest on the code under test) is printed.
- **The reference build's compressed bytes:** the digest and the compressed files (`outputs`) must equal those of
  (a) the harness's reference, clang `--target=wasm32-wasip1 -O2` on the same wasi-libc, run on the same engine, and
  (b) gcc -O2 and clang -O2 natively (x86-64, glibc): their digest is written into the manifest's `stdoutContains`, so
  the gate checks the gcc bytes without gcc. zstd's output depends only on the parameters and the input, not on the
  word size, as long as the parameters are the same (single-threaded, same version): checked, not assumed.
- **Their own test vectors and tests:** `tests/golden-decompression/*.zst` (must decompress),
  `tests/golden-decompression-errors/*.zst` (must fail), `tests/golden-compression/*` (compress, round trip);
  the unit and fuzz tests `tests/fuzzer.c` and `tests/zstreamtest.c` with a fixed seed and a fixed number of
  iterations; `tests/decodecorpus.c` (random valid frames, decoded and compared) with a fixed seed. (As built: the unit
  tests need `ZSTD_MULTITHREAD` from test106 on, zstreamtest's from its first, so the fuzzers run with `-t1`; the
  CLI's golden vectors through `zstd -t`.)

### xz / liblzma (rung 10)

- **Round trips** (our `roundtrip.c`): presets 0-9 and 0e-9e, the .xz and .lzma formats, every integrity check
  (none, CRC-32, CRC-64, SHA-256), the BCJ filters (x86, ARM, ARM64, RISC-V, …) and delta before LZMA2, the
  multi-call and the single-call APIs; digest as zstd's.
- **The reference's compressed bytes:** as zstd's (liblzma's encoder is deterministic for given options).
- **Their own tests and vectors:** the `tests/test_*.c` programs (tuktest; each exits 0 when its checks pass, 77
  when it skips), and `tests/files/` (good-, bad- and unsupported- .xz/.lzma/.lz files: our `xzfiles.c` decodes
  each and must accept every good file and reject every bad one, as `test_files.sh` asks of xz and xzdec).

### chibicc (rung 7)

- Run as `chibicc -cc1 -cc1-input IN -cc1-output OUT` (its driver forks `cc1`, `as` and `ld`; WASI has no
  processes). The oracle: chibicc built by ctk-c and by gcc -O2 emit the same assembler text for chibicc's own
  `test/*.c` and for a few ladder sources (chibicc's own sources: the self-compile input). The harness compares with
  its reference build (clang→wasm32) on the same engine; the reproduction script compares with gcc's chibicc natively.
- Headers: the tests need almost none (`test/test.h` declares what they call); `stdio.h` and `pthread.h` (three
  tests) and the self-compile come from a small header set of ours (`ours:sys/`), given to every build with `-I`,
  so no run reads the host's `/usr/include`.

## The port layer, and what ctk-c and the C library may lack

- **Threads:** none. zstd without `ZSTD_MULTITHREAD`, liblzma without `MYTHREAD_*` (its multithreaded encoder and
  decoder left out), as WASI p1 has none.
- **xz's `config.h`:** autoconf's, written by us for wasm32-wasip1 (`ours:config.h`), checked against what
  `configure` writes for the native build (a native configure run of the vetted release is allowed).
- **Intrinsics and assembly:** zstd's x86 assembly (`huf_decompress_amd64.S`) is excluded (`ZSTD_DISABLE_ASM`);
  BMI2 and SSE paths are behind `__x86_64__`/`__BMI2__` checks a wasm32 build does not take; liblzma's CRC
  CLMUL/ARM64 paths likewise. `__builtin_ctz`, `__builtin_clz`, `__builtin_expect`, `__builtin_prefetch` and
  unaligned access through `memcpy` or packed structs are what ctk-c must handle.
- **chibicc assumes LP64** (`long` holds 64-bit values: `%ld` with `int64_t`, `1L << 63`, `long` case ranges,
  `long double` constants written as x87 bytes). On wasm32 (ILP32) that is a different program, and passing an
  `int64_t` to `%ld` is undefined behaviour. The port is a patch (`ours:ilp32.patch`, applied by the harness after
  extraction): `int64_t` and `<inttypes.h>` formats where 64 bits are meant, x87 bytes computed from the value
  rather than from the host's `long double`. Each change is listed with its evidence in the manifest's notes.
  ctk-c's `long double` is `double` (CTK-018's decision), so a `long double` literal that a double cannot hold exactly
  gives other x87 bytes than gcc's: such differences are traced and listed, not blamed on ctk-c.
- **chibicc's driver:** `fork`, `execvp`, `waitpid` and `<sys/wait.h>` are not in wasi-libc; the patch takes the
  driver out under `__wasi__` (only `-cc1` runs).
- **Timing:** each project has a `workload` in its manifest (compress and decompress a generated corpus; chibicc
  compiling its own sources), timed by `tools/bench` (`--workloads programs`) on uu's reserved CPU: gcc -O2, clang -O2,
  clang→wasm32 on our backend (`ours`), ctk-c (`ctkc`).

## Implementation plan

1. Ticket, this plan, the diary.
2. zstd: manifest, `roundtrip.c`, the tests as programs, the native digests; fix what breaks (each fix with a failing
   test first).
3. xz: `config.h`, manifest, `roundtrip.c`, `xzfiles.c`, the `test_*.c` programs; fix what breaks.
4. chibicc: the patch, the header set, the manifest; the gcc comparison in the reproduction script.
5. `scripts/01-reproduce.sh`: fetch, build, run, report, and the native comparisons.
6. Timing on uu, recorded in `various/`.
7. Gate entries in `tools/gate/suites.ts`; `gate affected`, then one `gate full`.

## Outcome (2026-12-07)

All three rungs pass every run on ctk-c's build; the round trips' bytes equal the reference's and gcc's and clang's
natively, and chibicc built by ctk-c emits the same assembler text as chibicc built by gcc and clang for all 52
inputs. ctk-c needed one fix (a `-D` with parameters); the harness gained manifest patches. See the diary.

## Open questions

- Whether the zstd tests' output is deterministic enough for a line-by-line comparison with the reference (timings,
  speeds): lines that carry time are dropped by `ignoreLines`, as zlib's and SQLite's are.

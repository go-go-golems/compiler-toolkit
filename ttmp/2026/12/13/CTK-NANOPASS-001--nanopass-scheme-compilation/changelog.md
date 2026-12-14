# Changelog

## 2026-12-13

- Opened CTK-NANOPASS-001 under CTK-REPRO-001.
- Added the [guide](design-doc/01-building-a-scheme-compiler-in-small-passes.md) and [recorded probe](sources/probe.txt) against main at 5490a1b. Implementation remains open.

## 2026-12-13

Added the opt-in checked stages in 4c567b6. The shared Chibi observer, six new cases, Gate count of 80 per mode and paired timing experiment are in bd4c984.

## 2026-12-13

r5597 passed the Scheme tests on uu and bling, 80 per mode, along with typechecking. Both routes matched all 1,240 ordered Chibi observations in each mode on each host.

## 2026-12-13

5fe6d7b added all 27 triples of ordered effects, escaping sibling closures and continuation re-entry. The expected Scheme count increases to 83 per mode. The parent owns the updated Gate verification.

## 2026-12-13

Integrated x64 Gate passed 83 tests per mode. Timing job j5654 verified four full Chibi runs. The two pairs showed opposite compile differences under measured interference. Raw intervals and the CPU record are linked in the index.

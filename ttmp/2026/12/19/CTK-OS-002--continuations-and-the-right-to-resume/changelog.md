# Changelog

## 2026-12-19

- Initial workspace created

## 2026-12-19

Wrote and reviewed the Continuations chapter draft, including the two-frame example, compiler choices, admission protocol, replay and future review criteria. Implementation stays with the colleague.

## 2026-12-19

Confirmed reMarkable cloud delivery. OK: uploaded CTK-OS-002 Continuations and the Right to Resume.pdf -> /ai/2026/12/19/CTK-OS-002

## 2026-12-19

Built os/courier: compiled programs stop at their requests, move between native x86-64, native AArch64 and WebAssembly, and perform each request once when messages are lost or workers die. Measured the generated lowering (r11658).

### Related Files

- /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/courier/os/courier/README.md — the guide

## 2026-12-19

Fixed five defects found by a review of c22d462 (document 02 §14) and strengthened the tests that missed them. Checkpoint r11923 passes on uu and bling.

### Related Files

- /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/courier/os/courier/test/schedules.test.ts — every schedule with moves, saves, recovery and lost nodes

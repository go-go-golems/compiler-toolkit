# Changelog

## 2026-12-14

- Initial workspace created

## 2026-12-14

Opened the design and validation work against merged main a2ec1af.
- Recorded the local numerical experiment and delivered the design. OK: uploaded CTK-HM-001 Hindley Milner compiler.pdf -> /ai/2026/12/14/Compiler-Toolkit

## 2026-12-14

Parsed and resolved HM (8721a42), implemented inference and verified elaboration. Nine local cases passed in both modes.

## 2026-12-14

Added lexical instance sharing, closure conversion and bytecode execution after inference b764a42. Both modes pass 22 local tests.

## 2026-12-14

Qualified HM runtime 4557cea and subsequent Core checks, generated examples and CLI. All 27 cases passed twice under local Gate.

## 2026-12-14

Added a cross-compiler frame-slot allocator and made both terminal branches tail-call friendly in b106e37 and f0854cd.

## 2026-12-14

Implementation complete. Checkpoint r6809 passed both checks modes on uu and bling, plus TypeScript on uu. See CTK-ARCH-005 for integrated evidence.

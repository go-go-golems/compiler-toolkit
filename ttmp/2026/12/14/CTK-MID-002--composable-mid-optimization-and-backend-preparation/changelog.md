# Changelog

## 2026-12-14

- Initial workspace created

## 2026-12-14

Scoped implementation against 6e5cf36 and recorded the design, evidence and tasks. Production changes remain open.

## 2026-12-14

Validated the guide and uploaded its individual PDF to /ai/2026/12/14/CTK-ARCH-003. Implementation tasks stay open.

## 2026-12-14

Recorded optimizer order, cleanup and four frontend policies. Gate test r6162 passed 94 Mid checks in each mode and type checking.

## 2026-12-14

Added the fluent Mid strategy with real toolkit passes, per-occurrence evidence and one replay checkpoint. Targeted Gate r6184 passed.

## 2026-12-14

Native preparation and frontend choices landed in a88dcbd plus coordinated Elixir work in bd8bec9. JS compileProgram and runWhole now take midStrategy instead of optimize. Select baseline for the old false setting and standard for true. The C outer switch still controls dead-function removal. Gate r6208 and r6317 passed.

## 2026-12-14

Gate timing r6215 matched Clang in 27 native rounds. Added optimizer-only repeats and a C / Wasm occurrence census as isolated ticket measurements. The optimization strategy remains unchanged by default.

## 2026-12-14

Gate r6348 measured three replay workloads. Gate r6351 measured 160 standard pass visits on C and Wasm, 122 no-change results and 133 skips. All 12 native outputs matched Clang. Removing entry GVN made the GVN after LICM change C SHA-256. Compiler timings were noisy. No defaults changed.

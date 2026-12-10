# Changelog

## 2026-12-10

- Initial workspace created

- Design document written (design-doc/01, commit 4376503): D1-D9, questions Q1-Q9; evidence in sources/01-03 from scripts/01-02; diary log/01-diary.md

- The user's answers to Q1-Q9 (2026-12-10): "design questions: go with your recommendations". Every recommendation of §10.1 is decided; D1-D9 (§10.2) stand. Build diary: log/02-build-diary.md
- The user's update (2026-12-10): "minimize test burden … tests really should be focused on the work at hand … we can break any backwards compatibility that would make the design more elegant / streamlined / composable / consistent". D9 now: tier 0 per phase, no `test` request after phase 2, one narrowed checkpoint on x86-64 at the end
- Phase 1 (double fields) built: design §3.7 (as built), §12 (compatibility breaks); diary step 5

## 2026-12-10 — phase 2: elements kinds

V8's seven elements kinds with a FixedDoubleArray store, an array map per kind, compiled keyed access by kind
(design §4.5). The double paths of named and keyed sites are inline only where a profile saw HeapNumbers (a design
change for the React rung's size: +38% values when every site inlined them, +10% now; compileNative 59.2 s against
59.0). Fixed a found bug: `Object.freeze` left an array's `length` writable. New corpus program elementkinds.js.

## 2026-12-10 — phases 3 to 7

Known built-ins called directly (2e71604), one-byte search (cd1bf65), string + and flattening (e7e8002), number to
string without division and corpus strfast.js (650b0c7), the inline policy revised after the first timing (a820da5).
Timing before and after on uu (r3401, r3550) and bling; narrowed x86-64 checkpoint r3542 PASS (367 of 367).

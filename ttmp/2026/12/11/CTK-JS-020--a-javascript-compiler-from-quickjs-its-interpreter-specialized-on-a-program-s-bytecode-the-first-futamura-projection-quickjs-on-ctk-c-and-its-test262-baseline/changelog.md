# Changelog

## 2026-12-11

- Initial workspace created

## 2026-12-11

Intern guide (design-doc/01) written: QuickJS, ctk-c, mid, CTK-045's pass, the annotated interpreter (images, js_call_bytecode, catch table), binding by content, callee folding, apps/qjs, testing policy and gate setup with real plan output, phases A-D, risks and decisions. The stopped implementation run is superseded by a build agent working from the guide.

### Related Files

- /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-020/ttmp/2026/12/11/CTK-JS-020--a-javascript-compiler-from-quickjs-its-interpreter-specialized-on-a-program-s-bytecode-the-first-futamura-projection-quickjs-on-ctk-c-and-its-test262-baseline/design-doc/01-intern-guide-quickjs-futamura.md — the intern guide

## 2026-12-12

Phases A and B built: apps/qjs (QuickJS on ctk-c, test262 17,994 of 18,229), and programs with their functions compiled by specializing the interpreter: 420 of 532 corpus functions, 55 of 55 programs correct, 1.2 to 3.4 times fewer instructions than interpreted. specializeMid extended for QuickJS's idioms. Implementation report: design-doc/02.

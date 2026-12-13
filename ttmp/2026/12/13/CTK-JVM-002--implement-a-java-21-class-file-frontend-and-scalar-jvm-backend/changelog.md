# Changelog

## 2026-12-13

- Initial workspace created

## 2026-12-13

Added the Java 21 scalar class codec, Mid backend and static JVM frontend. Ordinary tests passed in both toolkit modes after repairing the class attributes count and a stack-height type check.

## 2026-12-13

OpenJDK verified fresh classes. Both differential checks caught the planted XOR mutation. Restored compiler sources and passed the five-suite gate. Recorded code sizes and the complete reproducer.

## 2026-12-13

Implemented scalar Java 21 class translation in both directions. Verified imported and independent methods with OpenJDK and exercised the XOR fault.

## 2026-12-13

Added an adapted differential comparison of 115 integer methods from ten pinned OpenJDK C2 jtreg files. Both toolkit modes passed 1,495 method/vector rows each. Kept all GPLv2-only Java sources external.
- Registered both OpenJDK suites in the shared gate, moved the scripts into apps/jvm/conformance and added an entry-backedge verifier regression.

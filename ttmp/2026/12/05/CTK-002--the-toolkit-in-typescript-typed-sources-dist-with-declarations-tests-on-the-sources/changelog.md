# Changelog

## 2026-12-05

- Initial workspace created

## 2026-12-05 (later)

- The toolkit is an npm-workspaces monorepo: `packages/toolkit` (the published package), `apps/` for applications.
- The toolkit is TypeScript (0.2.0): typed IRs, builders and values; `dist/` with declarations; tests on the sources
  and on the build, in both check modes, plus a types test; QuickJS runs the stripped sources; run time unchanged
  (stripped-token comparison, doc outputs identical, gb-riscv32 golden 1,728/1,728 regions equal).

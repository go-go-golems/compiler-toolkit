# Changelog

## 2026-12-23

- Added `apps/sqlite`: the `vdbe` IR, rules and SQLite's plans into it, bytecode and WebAssembly out of it (5844f89).
- Registered its suite with the gate and the workflow (cf0e353).
- Wrote the handout. Following it from the repository root found that the command line looked for files in the wrong directory (fe482a6).
- Merged main with #129 and #130 (ed8f5a4f).
- After the first review: blobs in queries, `INTEGER PRIMARY KEY DESC`, `ANY` in `STRICT` tables, and what `toSql` compares. The random tests make all of these now.
- Broke the code in 27 places and recorded what notices. That added a check to `verify`, and a test that compiled code refuses a lookup which goes on past its key.

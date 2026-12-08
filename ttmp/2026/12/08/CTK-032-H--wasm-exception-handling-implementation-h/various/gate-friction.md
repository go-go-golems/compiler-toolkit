# Gate friction

## 2026-12-08 Documentation path mismatch
- **Command:** `cat packages/toolkit/README.md && cat docs/guide.md && cat docs/design.md`
- **What happened:** `cat: docs/guide.md: No such file or directory`; because the command used `&&`, `docs/design.md` was not read either.
- **What I expected:** the project brief's root-relative `docs/` paths to exist.
- **Cost:** less than a minute; located toolkit docs under `packages/toolkit/docs/` and read both.
- **Severity:** annoyed

## 2026-12-08 Gate test is pending, local typecheck found cross-cutting model errors
- **Command:** `npm run check` (from `apps/wasm`)
- **What happened:** TypeScript failed with `Property 'catches' does not exist on type 'Instr'`, and adding tag kinds exposed unhandled tag cases in runtime, validator, RV32 metadata, Wasm encoding and x64 metadata. The full exact output was emitted by `tsc -p tsconfig.json`.
- **What I expected:** the decode model additions to typecheck locally before the gate completed.
- **Cost:** several minutes to identify all consumers; gate request `r1138` is independently running. Fixing the model consumers next.
- **Severity:** slowed

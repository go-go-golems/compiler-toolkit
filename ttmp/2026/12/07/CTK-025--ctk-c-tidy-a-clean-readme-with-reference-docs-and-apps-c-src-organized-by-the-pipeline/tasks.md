# Tasks

## Done

- [x] Ticket, design doc, diary
- [x] src/ into front/, sema/, link/, lower/, run/ (git mv), every importer updated, no shims (4001000)
- [x] sema/const.ts and walk into sema/tast.ts (d43c934); index.ts without the midfile re-export (fa5f779)
- [x] README rewritten; reference material in apps/c/docs (9dffe63)
- [x] Output identity: 705 programs, mid -O0, mid, Wasm identical to b016d0e (scripts/01, various/01-*)
- [x] apps/c tests both modes (200/200), type-checks

## TODO

- [x] `npm run gate -- affected --base b016d0e` (PASS, various/gate-affected-9dffe63.md)
- [x] `npm run gate -- full` once (PASS at 45ed44d, various/gate-full-45ed44d.md)
- [x] After CTK-023 and CTK-024 merge: split sema/sema.ts and lower/lower.ts by the design doc's plan (05146bf, b8ab058,
  1126beb, docs 1b27196; snapshot identical to ba6f512, various/02-*; log/02-diary-the-sema-and-lower-split.md)
